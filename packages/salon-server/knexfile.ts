import "./src/config/load-env.ts";
import type { Knex } from "knex";

const config: Knex.Config = {
  client: "mysql2",
  connection: {
    host: process.env.MYSQL_HOST ?? "127.0.0.1",
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER ?? "root",
    password: process.env.MYSQL_PASSWORD ?? "",
    database: process.env.MYSQL_DATABASE ?? "salon_platform",
    timezone: "Z",
    dateStrings: true,
    charset: "utf8mb4",
  },
  pool: { min: 0, max: 10 },
  migrations: {
    directory: "./database/migrations",
    extension: "ts",
    loadExtensions: [".ts"],
  },
  seeds: {
    directory: "./database/seeds",
    extension: "ts",
    loadExtensions: [".ts"],
  },
};

export default config;
