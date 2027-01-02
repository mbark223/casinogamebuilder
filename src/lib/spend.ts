// What paid clips may cost: a limit for each clip, FAL_MAX_USD, and one for all of them in a calendar month, FAL_MONTH_USD.
import { UserError, type Library } from "./library";

type Limits = { maxUsd: number; monthUsd: number | null };
/** Counts a clip before it is started, in one step, so that two people can't both use the last of the month's money. */
export async function reserve(lib: Library, id: string, usd: number, limits: Limits) {
  if (usd > limits.maxUsd) {
    console.warn(`Paid clip refused: $${usd.toFixed(2)} is over FAL_MAX_USD, $${limits.maxUsd.toFixed(2)}.`);
    throw new UserError("This clip is over the spending limit for one clip. Make it shorter or pick another model.");
  }
  const [kept] = await lib.rows(
    `insert into paid_clips (id, usd) select $1::uuid, $2::double precision where $3::double precision is null or $2::double precision + coalesce((select sum(usd) from paid_clips
      where date_trunc('month', started_at at time zone 'America/New_York') = date_trunc('month', now() at time zone 'America/New_York')), 0) <= $3::double precision + 0.005 returning id`, [id, usd, limits.monthUsd]);
  if (kept) return;
  console.warn(`Paid clip refused: $${usd.toFixed(2)} more would go over FAL_MONTH_USD, $${limits.monthUsd!.toFixed(2)}.`);
  throw new UserError("This month's spending limit for paid clips has been reached. Ask whoever runs the app to raise it.");
}
/** Gives the money back when fal certainly didn't start the clip. When that is unclear, it stays counted. */
export async function release(lib: Library, id: string, why: unknown) {
  if (!(why instanceof UserError) || /dashboard before trying again/i.test(why.message)) return;
  await lib.rows("delete from paid_clips where id = $1", [id]);
}
