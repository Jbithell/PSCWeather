import { count, desc, gt, sql } from "drizzle-orm";
import { data } from "react-router";
import * as schema from "../../database/schema.d";
import { dbContext } from "../context";
import type { Route } from "./+types/status";

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const db = context.get(dbContext);
  const [
    successfulResult,
    disregardedResult,
    currentHourHeartbeat,
    previousHourHeartbeat,
    disregardReasons,
  ] = await Promise.all([
    db
      .select({ count: count() })
      .from(schema.Observations)
      .where(gt(schema.Observations.timestamp, sql`(unixepoch() - 60 * 30)`)),
    db
      .select({ count: count() })
      .from(schema.DisregardedObservations)
      .where(
        gt(
          schema.DisregardedObservations.timestamp,
          sql`(unixepoch() - 60 * 30)`
        )
      ),
    db
      .select({ pingCount: schema.Heartbeats.pingCount })
      .from(schema.Heartbeats)
      .where(
        sql`${schema.Heartbeats.hourStartTimestamp} = unixepoch(strftime('%Y-%m-%d %H:00:00', 'now'))`
      )
      .limit(1),
    db
      .select({ pingCount: schema.Heartbeats.pingCount })
      .from(schema.Heartbeats)
      .where(
        sql`${schema.Heartbeats.hourStartTimestamp} = (unixepoch(strftime('%Y-%m-%d %H:00:00', 'now')) - 3600)`
      )
      .limit(1),
    // Why observations were disregarded - tells "outdoor sensors are silent" apart from "data is corrupt"
    db
      .select({
        reason: schema.DisregardedObservations.disregardReasonFriendly,
        count: count(),
      })
      .from(schema.DisregardedObservations)
      .where(
        gt(
          schema.DisregardedObservations.timestamp,
          sql`(unixepoch() - 60 * 30)`
        )
      )
      .groupBy(schema.DisregardedObservations.disregardReasonFriendly)
      .orderBy(desc(count())),
  ]);

  return data({
    successfulObservationsLast30Min: successfulResult[0].count,
    disregardedObservationsLast30Min: disregardedResult[0].count,
    disregardReasonsLast30Min: disregardReasons,
    heartbeatCurrentHour: currentHourHeartbeat[0]?.pingCount ?? 0,
    heartbeatPreviousHour: previousHourHeartbeat[0]?.pingCount ?? 0,
    minutesIntoCurrentHour: new Date().getMinutes(),
  });
}
