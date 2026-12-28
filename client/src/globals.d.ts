declare module "*.png" {
  const src: string;
  export default src;
}
declare module "*.css";

interface Window {
  __KRONOS_PWA__?: { swUrl: string; scope: string; iconUrl: string };
  __KRONOS_BUILD__?: { version: string; builtAt: string };
}
