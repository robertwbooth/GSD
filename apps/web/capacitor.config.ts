import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.gsd.tasks",
  appName: "GSD",
  webDir: "dist",
  // Keep the app below the status bar on Android 15, which otherwise draws apps edge to edge.
  android: { backgroundColor: "#ffffff", adjustMarginsForEdgeToEdge: "auto" },
  plugins: {
    LocalNotifications: { smallIcon: "ic_stat_gsd", iconColor: "#4772fa" },
  },
};

export default config;
