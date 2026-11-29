const logger = require("./logger");

const CLICK_MM = 0.2; // One tip of the rain bucket

/**
 * Turn a LOOP2 packet (section X.2 of the manual) into an object.
 * The packet must already have passed its CRC check.
 *
 * When the console has no value for a sensor it sends a "dashed" placeholder
 * rather than an error - those are passed through as-is (so they can be seen in
 * the disregarded observations) and explained in `disregardReason`.
 * @param {Buffer} packet
 */
const parser = (packet) => {
  const temperatureRaw = packet.readInt16LE(12); // In degrees F multiplied by 10. 32767 = dashed
  const data = {
    barTrend: packet.readInt8(3), // current 3-hour barometer trend
    barometer: packet.readUInt16LE(7), // In Hg/1000
    temperatureF: (temperatureRaw / 10).toFixed(1),
    windSpeed: packet.readUInt8(14).toFixed(1), // in MPH. 255 = dashed
    windDirection: packet.readUInt16LE(16), // In degrees, 1 to 360. 0 = no wind data
    wind10MinAverage: (packet.readUInt16LE(18) / 10).toFixed(1), // in MPH - an average of the last 10 minutes
    wind2MinAverage: (packet.readUInt16LE(20) / 10).toFixed(1), // in MPH - an average of the last 2 minutes
    windGust: packet.readUInt16LE(22).toFixed(1), // in whole MPH (the manual says tenths, but the console disagrees) - gust of the last 10 minutes. 255 = dashed
    windGustDirection: packet.readUInt16LE(24).toFixed(1), // In degrees. 0 = no gust data
    dewPoint: packet.readInt16LE(30), // In Degrees F (255 = dashed)
    humidity: packet.readUInt8(33), // in %. 255 = dashed
    rainRate: (packet.readUInt16LE(41) * CLICK_MM).toFixed(1), // in mm per hour
    uv: packet.readUInt8(43), // UV index
    solarRadiation: packet.readUInt16LE(44), // in W/m2. 32767 = no sensor (the Vantage Vue doesn't have one)
    last15MinRain: (packet.readUInt16LE(52) * CLICK_MM).toFixed(1), // in mm
    lastHourRain: (packet.readUInt16LE(54) * CLICK_MM).toFixed(1), // in mm
    last24HourRain: (packet.readUInt16LE(58) * CLICK_MM).toFixed(1), // in mm
    timestamp: new Date().toISOString(),
  };
  data.temperatureC = ((parseFloat(data.temperatureF) - 32) * (5 / 9)).toFixed(
    1
  ); // Temperature in degrees C

  const dashed = [];
  if (data.windDirection === 0) dashed.push("wind direction");
  if (data.windSpeed == 255) dashed.push("wind speed");
  if (data.windGust == 255) dashed.push("wind gust");
  if (temperatureRaw === 32767) dashed.push("temperature");
  if (data.humidity === 255) dashed.push("humidity");
  if (data.dewPoint === 255) dashed.push("dew point");

  data.disregardReason = "";
  if (dashed.length > 0) {
    data.disregardReason = `Console has no data from the outdoor sensors for: ${dashed.join(
      ", "
    )}`;
  } else if (data.windDirection > 360) {
    data.disregardReason = "Wind direction out of range";
  } else if (
    data.windSpeed > 150 ||
    data.temperatureC > 60 ||
    data.humidity > 100
  ) {
    data.disregardReason = "Wind speed/temperature/humidity are too high";
  }
  if (data.disregardReason) logger.log("warn", data.disregardReason, data);
  return data;
};
module.exports = parser;
