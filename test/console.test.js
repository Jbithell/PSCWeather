const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const crc16 = require("../src/crc");
const VantageConsole = require("../src/console");

process.env.LOG_LEVEL = "error";
const parser = require("../src/parser");

const quietLogger = { log: () => {} };
const fastTimings = { wakeTimeout: 20, ackTimeout: 20, packetTimeout: 40 };

/** Build a LOOP2 packet with a valid CRC */
function buildPacket(fields = {}) {
  const packet = Buffer.alloc(99, 0xff);
  packet.write("LOO", 0, "latin1");
  packet.writeInt8(0, 3);
  packet.writeUInt8(1, 4);
  packet.writeUInt16LE(29962, 7);
  packet.writeInt16LE(fields.temperature ?? 522, 12); // 52.2F - low byte is 0x0A
  packet.writeUInt8(fields.windSpeed ?? 10, 14); // 10mph is 0x0A
  packet.writeUInt16LE(fields.windDirection ?? 266, 16); // 266 is 0x010A
  packet.writeUInt16LE(10, 18);
  packet.writeUInt16LE(104, 20);
  packet.writeUInt16LE(fields.windGust ?? 21, 22);
  packet.writeUInt16LE(270, 24);
  packet.writeInt16LE(fields.dewPoint ?? 49, 30);
  packet.writeUInt8(fields.humidity ?? 87, 33);
  packet.writeUInt16LE(15, 41);
  packet.writeUInt8(0xff, 43);
  packet.writeUInt16LE(32767, 44);
  packet.writeUInt16LE(10, 50); // 2.0mm of daily rain, another 0x0A
  packet.writeUInt16LE(1, 52);
  packet.writeUInt16LE(3, 54);
  packet.writeUInt16LE(10, 58);
  packet.writeUInt8(0x0a, 95);
  packet.writeUInt8(0x0d, 96);
  packet.writeUInt16BE(crc16(packet.subarray(0, 97)), 97);
  return packet;
}

/** A pretend console on the other end of a serial port */
class FakePort extends EventEmitter {
  constructor(respond) {
    super();
    this.respond = respond;
    this.written = [];
  }
  write(buffer, callback) {
    const text = buffer.toString("latin1");
    this.written.push(text);
    callback();
    const replies = this.respond(text, this.written.length) || [];
    for (const reply of [].concat(replies)) {
      setImmediate(() => this.emit("data", Buffer.from(reply)));
    }
  }
}

test("crc matches the worked example in the manual", () => {
  assert.strictEqual(crc16(Buffer.from([0xc6, 0xce, 0xa2, 0x03])), 0xe2b4);
  assert.strictEqual(
    crc16(Buffer.from([0xc6, 0xce, 0xa2, 0x03, 0xe2, 0xb4])),
    0
  );
});

test("reads a packet full of 0x0A bytes, delivered in awkward chunks", async () => {
  const packet = buildPacket();
  const port = new FakePort((text) => {
    if (text === "\n") return "\n\r";
    if (text === "LPS 2 1\n")
      return [
        Buffer.from([0x06]),
        packet.subarray(0, 15),
        packet.subarray(15, 60),
        packet.subarray(60),
      ];
  });
  const vantage = new VantageConsole(port, quietLogger, fastTimings);
  const data = parser(await vantage.readLoop2());
  assert.strictEqual(data.windSpeed, "10.0");
  assert.strictEqual(data.windDirection, 266);
  assert.strictEqual(data.temperatureF, "52.2");
  assert.strictEqual(data.wind10MinAverage, "1.0");
  assert.strictEqual(data.windGust, "21.0");
  assert.strictEqual(data.rainRate, "3.0");
  assert.strictEqual(data.last24HourRain, "2.0");
  assert.strictEqual(data.disregardReason, "");
});

test("retries the wake up, and ignores stale bytes", async () => {
  const packet = buildPacket();
  const port = new FakePort((text, writeCount) => {
    if (text === "\n") return writeCount < 3 ? [] : "\n\r";
    if (text === "LPS 2 1\n") return [Buffer.from([0x06]), packet];
  });
  const vantage = new VantageConsole(port, quietLogger, fastTimings);
  port.emit("data", Buffer.from("LOOjunk"));
  assert.deepStrictEqual(await vantage.readLoop2(), packet);
  assert.deepStrictEqual(port.written, ["\n", "\n", "\n", "LPS 2 1\n"]);
});

test("fails if the console never wakes", async () => {
  const vantage = new VantageConsole(
    new FakePort(() => []),
    quietLogger,
    fastTimings
  );
  await assert.rejects(vantage.readLoop2(), /did not wake up/);
});

test("rejects a corrupted packet", async () => {
  const packet = buildPacket();
  packet[14] = 11;
  const port = new FakePort((text) =>
    text === "\n" ? "\n\r" : [Buffer.from([0x06]), packet]
  );
  const vantage = new VantageConsole(port, quietLogger, fastTimings);
  await assert.rejects(vantage.readLoop2(), /CRC/);
});

test("rejects a missing ACK and a short packet", async () => {
  const nak = new FakePort((text) => (text === "\n" ? "\n\r" : "\x21"));
  await assert.rejects(
    new VantageConsole(nak, quietLogger, fastTimings).readLoop2(),
    /did not acknowledge/
  );
  const short = new FakePort((text) =>
    text === "\n" ? "\n\r" : [Buffer.from([0x06]), buildPacket().subarray(0, 50)]
  );
  await assert.rejects(
    new VantageConsole(short, quietLogger, fastTimings).readLoop2(),
    /Timed out/
  );
});

test("RXTEST waits for OK", async () => {
  const port = new FakePort((text) =>
    text === "\n" ? "\n\r" : "\n\rOK\n\r"
  );
  await new VantageConsole(port, quietLogger, fastTimings).leaveSetupScreen();
  assert.deepStrictEqual(port.written, ["\n", "RXTEST\n"]);
});

test("explains dashed values when the outdoor sensors are silent", () => {
  const data = parser(
    buildPacket({
      temperature: 32767,
      windSpeed: 0,
      windDirection: 0,
      humidity: 255,
      dewPoint: 255,
    })
  );
  assert.match(data.disregardReason, /no data from the outdoor sensors/);
  assert.match(data.disregardReason, /wind direction, temperature, humidity/);
});
