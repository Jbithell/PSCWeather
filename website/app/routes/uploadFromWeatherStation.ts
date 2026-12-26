import { data } from "react-router";
import * as schema from "../../database/schema.d";
import {
  observationFromWeatherStation,
  observationInsertSchema,
} from "../../database/schema.d";
import { dispatchObservation } from "../../workers/uploads";
import { cloudflareContext, dbContext } from "../context";
import type { Route } from "./+types/uploadFromWeatherStation";

export async function action({ request, context, params }: Route.ActionArgs) {
  const cloudflare = context.get(cloudflareContext);
  const db = context.get(dbContext);
  if (request.method !== "PUT" || !request.body) {
    return data(
      {
        error: "Invalid request method or empty body",
      },
      { status: 400 }
    );
  }
  const requestBody = await request.json();
  if (!requestBody) {
    return data(
      {
        error: "Invalid request body",
      },
      { status: 400 }
    );
  }
  console.debug("Received data from weather station", requestBody);

  const uploadSecret = await cloudflare.env.KV.get(
    "UPLOAD_FROM_WEATHER_STATION_SECRET"
  );
  if (params.secret !== uploadSecret) {
    return data(
      {
        error: "Incorrect secret",
      },
      { status: 401 }
    );
  }

  // First, check this is a valid request from the weather station - don't care if the data is valid or not, just that the structure is correct
  const validatedFormData = await observationFromWeatherStation.safeParseAsync(
    requestBody
  );
  if (!validatedFormData.success) {
    console.log(
      "Error in data packet from weather station",
      requestBody,
      validatedFormData.error
    );
    return data(
      {
        error: "Error in data packet from weather station",
        errors: validatedFormData.error,
      },
      { status: 400 }
    );
  }

  // Okay, so we have a valid data packet from the weather station, now we need to validate the data
  // We need to parse the data from the weather station, and convert it to the correct types
  const parsedData = validatedFormData.data;
  const { timestamp, disregardReason, ...rest } = parsedData;
  const fullValidation = await observationInsertSchema.safeParseAsync({
    data: {
      ...rest,
    },
    timestamp,
  });
  if (!fullValidation.success) {
    // The data is not valid, so we need to return an error
    cloudflare.ctx.waitUntil(
      db.insert(schema.DisregardedObservations).values({
        data: rest,
        timestamp: new Date(timestamp),
        disregardReasonFriendly: disregardReason || "Failed validation",
        disregardReasonDetailed: JSON.stringify(fullValidation.error),
      })
    );
    return data({
      message: "Observation received, and will be disregarded",
    });
  } else {
    // The data is valid, so we need to insert it into the database, and then upload it to the other services
    cloudflare.ctx.waitUntil(
      db.insert(schema.Observations).values(fullValidation.data)
    );
    cloudflare.ctx.waitUntil(
      dispatchObservation(
        cloudflare.env,
        db,
        fullValidation.data
      )
    );
    return data({
      message: "Observation received",
    });
  }
}
