const crc16 = require("./crc");

const LF = 0x0a;
const ACK = 0x06;
const WAKE_REPLY = Buffer.from("\n\r");
const LOOP_PACKET_LENGTH = 99;

/**
 * Talks to a Davis Vantage console over a serial port, following the
 * "Vantage Serial Communication Reference Manual" (the PDF in the root of this repo).
 *
 * Everything the console sends after a command is binary, so the incoming bytes
 * are never split on a delimiter - any data byte can be 0x0A. Instead we read an
 * exact number of bytes and check the CRC.
 */
class VantageConsole {
  /**
   * @param {object} port something with `on("data", fn)` and `write(buffer, callback)` - i.e. a SerialPort
   * @param {object} logger
   * @param {object} [timings] overridable so the tests don't have to wait
   */
  constructor(port, logger, timings = {}) {
    this.port = port;
    this.logger = logger;
    this.timings = {
      wakeTimeout: 1200, // The manual's "reasonable interval" to wait for the console to wake
      wakeAttempts: 3,
      ackTimeout: 2000,
      packetTimeout: 4000,
      ...timings,
    };
    this.received = Buffer.alloc(0);
    this.notify = null;
    port.on("data", (chunk) => {
      this.received = Buffer.concat([this.received, chunk]);
      if (this.notify) this.notify();
    });
  }

  write(data) {
    return new Promise((resolve, reject) => {
      this.port.write(Buffer.from(data, "latin1"), (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  /** Throw away anything received so far, so stale bytes can't be mistaken for a reply */
  discardInput() {
    if (this.received.length > 0) {
      this.logger.log(
        "debug",
        `Discarding ${this.received.length} unexpected bytes`,
        this.received
      );
    }
    this.received = Buffer.alloc(0);
  }

  /**
   * Wait until `isReady(received)` returns a number of bytes to take off the front of the buffer
   * @returns {Promise<Buffer>} everything up to that point
   */
  waitFor(isReady, timeoutMs, description) {
    return new Promise((resolve, reject) => {
      const check = () => {
        const take = isReady(this.received);
        if (take === false) return false;
        const result = this.received.subarray(0, take);
        this.received = this.received.subarray(take);
        clearTimeout(timer);
        this.notify = null;
        resolve(result);
        return true;
      };
      const timer = setTimeout(() => {
        this.notify = null;
        reject(
          new Error(
            `Timed out after ${timeoutMs}ms waiting for ${description} (${this.received.length} bytes received)`
          )
        );
      }, timeoutMs);
      this.notify = check;
      check();
    });
  }

  readBytes(count, timeoutMs, description) {
    return this.waitFor(
      (received) => (received.length >= count ? count : false),
      timeoutMs,
      description
    );
  }

  readUntil(sequence, timeoutMs, description) {
    return this.waitFor(
      (received) => {
        const index = received.indexOf(sequence);
        return index === -1 ? false : index + sequence.length;
      },
      timeoutMs,
      description
    );
  }

  /**
   * The console sleeps whenever it can, and may miss the first character it is sent.
   * Section V of the manual: send a line feed, expect "\n\r" back, try up to 3 times.
   */
  async wake() {
    for (let attempt = 1; attempt <= this.timings.wakeAttempts; attempt++) {
      this.discardInput();
      await this.write("\n");
      try {
        await this.readUntil(
          WAKE_REPLY,
          this.timings.wakeTimeout,
          "the console to wake"
        );
        return;
      } catch (error) {
        this.logger.log("debug", `Wake attempt ${attempt} failed`);
      }
    }
    throw new Error(
      `Console did not wake up after ${this.timings.wakeAttempts} attempts`
    );
  }

  /**
   * After a power cut the console boots into its "Receiving from..." setup screen and
   * sits there until someone presses a button. RXTEST moves it on to the normal screen.
   */
  async leaveSetupScreen() {
    await this.wake();
    await this.write("RXTEST\n");
    await this.readUntil(
      Buffer.from("OK\n\r"),
      this.timings.ackTimeout,
      "the reply to RXTEST"
    );
  }

  /**
   * Request a single LOOP2 packet
   * @returns {Promise<Buffer>} the 99 byte packet, which has passed its CRC check
   */
  async readLoop2() {
    await this.wake();
    this.discardInput();
    await this.write("LPS 2 1\n");
    const ack = await this.readBytes(
      1,
      this.timings.ackTimeout,
      "the console to acknowledge LPS"
    );
    if (ack[0] !== ACK) {
      throw new Error(
        `Console did not acknowledge LPS (got 0x${ack[0].toString(16)})`
      );
    }
    const packet = await this.readBytes(
      LOOP_PACKET_LENGTH,
      this.timings.packetTimeout,
      "the LOOP2 packet"
    );
    if (crc16(packet) !== 0) {
      throw new Error("LOOP2 packet failed its CRC check");
    }
    if (packet.toString("latin1", 0, 3) !== "LOO" || packet[4] !== 1) {
      throw new Error("Console replied with something other than a LOOP2 packet");
    }
    return Buffer.from(packet);
  }
}
VantageConsole.LF = LF;
module.exports = VantageConsole;
