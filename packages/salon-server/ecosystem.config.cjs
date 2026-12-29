/** PM2 process file. Set NODE_ENV=production on real hosts. */
module.exports = {
  apps: [
    {
      name: "salon-platform-api",
      cwd: ".",
      script: "npm",
      args: "run start",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      max_memory_restart: "512M",
      time: true,
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
