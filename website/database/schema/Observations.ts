import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { z } from "zod";

export const Observations = sqliteTable(
  "observations",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    timestamp: integer("timestamp", { mode: "timestamp" }).notNull(), // Time of the actual observation
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => sql`(unixepoch())`), // Time of the observation being put in the database
    data: text({ mode: "json" }).$type<ObservationData>().notNull(),
    exportedToR2: integer("exported_to_r2", { mode: "boolean" })
      .default(false)
      .notNull(),
  },
  (table) => [
    index("observations_timestamp_idx").on(table.timestamp),
    index("observations_created_at_idx").on(table.createdAt),
    // Partial index - most rows are already exported, so this stays small instead of covering the whole table
    index("observations_pending_export_idx")
      .on(table.timestamp)
      .where(sql`${table.exportedToR2} = 0`),
  ]
);

const observationDataSchema = z.object({
  temperatureF: z.coerce.number().gt(-460).lt(150),
  temperatureC: z.coerce.number().gt(-273).lt(150),
  windSpeed: z.coerce.number().gte(0).lte(200), // mph
  windDirection: z.coerce.number().gt(0).lte(360),
  wind10MinAverage: z.coerce.number().gte(0).lte(200), // mph
  wind2MinAverage: z.coerce.number().gte(0).lte(200), // mph
  windGust: z.coerce.number().gte(0).lte(200), // mph, highest in the last 10 minutes
  windGustDirection: z.coerce.number().gte(0).lte(360), // 0 = no gust recorded yet
  dewPoint: z.coerce.number().gt(-460).lt(150), // Fahrenheit
  //rainRate: z.coerce.number().positive(), // mm per hour
  //uv: z.coerce.number(), // UV Index - Weather station doesn't really support this properly
  humidity: z.coerce.number().gte(0).lte(100),
  solarRadiation: z.coerce.number(), // watt/meter^2 - always 32767 (no sensor) on a Vantage Vue
  // The limits on rain are roughly double the UK records, so only catch nonsense
  last15MinRain: z.coerce.number().gte(0).lte(100), // mm
  lastHourRain: z.coerce.number().gte(0).lte(200), // mm
  last24HourRain: z.coerce.number().gte(0).lte(600), // mm
});
// A raw weather station observation - which may or may not be valid
export const observationFromWeatherStation = z.object({
  temperatureF: z.coerce.number(),
  windSpeed: z.coerce.number(),
  windDirection: z.coerce.number(),
  wind10MinAverage: z.coerce.number(),
  wind2MinAverage: z.coerce.number(),
  windGust: z.coerce.number(),
  windGustDirection: z.coerce.number(),
  dewPoint: z.coerce.number(),
  //rainRate: z.coerce.number(),
  //uv: z.coerce.number(),
  humidity: z.coerce.number(),
  solarRadiation: z.coerce.number(),
  last15MinRain: z.coerce.number(),
  lastHourRain: z.coerce.number(),
  last24HourRain: z.coerce.number(),
  temperatureC: z.coerce.number(),
  timestamp: z.string(),
  disregardReason: z.string().optional(),
});

export type ObservationData = z.infer<typeof observationDataSchema>;
export type ObservationDataFromWeatherStation = z.infer<
  typeof observationFromWeatherStation
>;
export const observationInsertSchema = z.object({
  data: observationDataSchema,
  timestamp: z.coerce.date(),
});
export type ObservationInsert = z.infer<typeof observationInsertSchema>;
