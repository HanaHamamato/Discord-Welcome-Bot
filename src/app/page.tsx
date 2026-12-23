import { db } from "@/db";
import { sql } from "drizzle-orm";
import { WelcomeConsole } from "@/components/WelcomeConsole";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await db.execute(sql`select 1`);
  return <WelcomeConsole />;
}
