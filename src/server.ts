import { createApp } from "./app";

const PORT = Number(process.env.PORT ?? 4000);
const DB_URL = process.env.JSON_SERVER_URL ?? "http://localhost:3001";
const { app } = createApp({ dbUrl: DB_URL });

app.listen(PORT, () => {
  console.log(`CampusPrint backend listening on http://localhost:${PORT}`);
  console.log(`Using JSON Server database at ${DB_URL}`);
});
