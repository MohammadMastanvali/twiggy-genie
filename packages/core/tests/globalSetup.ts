import { TEST_DATABASE_URL, resetDatabase, seedFixtures } from "../src/testing.js";
export default async function () {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  await resetDatabase();
  await seedFixtures();
}
