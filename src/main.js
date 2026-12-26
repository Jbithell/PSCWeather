const { SerialPort } = require("serialport");
const logger = require("./logger");
const VantageConsole = require("./console");
const responseParser = require("./parser");
const sleep = require("./sleep");
const cloudflare = require("./targets/cloudflare");
const cloudflareHeartbeat = require("./targets/cloudflareHeartbeat");

const POLL_INTERVAL_MS = 30000; // The data isn't that exciting
const MAX_CONSECUTIVE_FAILURES = 10; // About 5 minutes of the console not answering properly
const SILICON_LABS_VENDOR_ID = "10c4"; // The WeatherLink USB data logger is a CP210x USB to serial bridge

/**
 * Give up and let the container restart policy start us again from scratch, which
 * reopens the serial port. The delay stops a missing device causing a tight restart loop.
 */
async function restart(reason) {
  logger.log("error", `${reason} - exiting so the container restarts`);
  await sleep(10000);
  process.exit(1);
}

/**
 * The data logger normally appears as /dev/ttyUSB0, but if it drops off the USB bus
 * and comes back it can be given a different number, so go looking for it.
 */
async function findSerialPort() {
  if (process.env.SERIAL_PORT) return process.env.SERIAL_PORT;
  try {
    const ports = await SerialPort.list();
    const logger_ =
      ports.find(
        (port) =>
          port.vendorId &&
          port.vendorId.toLowerCase() === SILICON_LABS_VENDOR_ID
      ) || ports.find((port) => port.path.startsWith("/dev/ttyUSB"));
    if (logger_) return logger_.path;
  } catch (error) {
    logger.log("warn", "Could not list serial ports", error);
  }
  return "/dev/ttyUSB0";
}

async function pollForever(vantage) {
  try {
    await vantage.leaveSetupScreen();
    logger.log("info", "Console is awake and out of its setup screen");
  } catch (error) {
    // Not fatal - if the console really isn't answering, the loop below will notice
    logger.log("warn", `Could not send RXTEST: ${error.message}`);
  }

  let consecutiveFailures = 0;
  for (;;) {
    try {
      const packet = await vantage.readLoop2();
      consecutiveFailures = 0;
      const response = responseParser(packet);
      logger.log("debug", "Received parsed weather data", response);
      cloudflare(response); // Send the data to cloudflare, whether its valid or not
    } catch (error) {
      consecutiveFailures++;
      logger.log(
        "warn",
        `Failed to read from console (${consecutiveFailures} in a row): ${error.message}`
      );
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        return restart("Console has stopped responding");
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

async function main() {
  const path = await findSerialPort();
  logger.log("info", `Booted - connecting to Serial on ${path}`);
  const port = new SerialPort({ path, baudRate: 19200, autoOpen: false });
  port.on("error", (error) => {
    logger.log("error", error);
  });
  port.on("close", () => {
    restart("Serial port closed");
  });
  port.open((error) => {
    if (error) {
      restart(`Could not open serial port: ${error.message}`);
      return;
    }
    logger.log("info", "Serial port opened successfully");
    pollForever(new VantageConsole(port, logger));
  });
}

setInterval(cloudflareHeartbeat, 60000); // Send a heartbeat to Cloudflare every minute
main();
