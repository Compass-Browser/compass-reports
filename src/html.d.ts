// The dashboard is bundled as text (scripts/build.mjs).
declare module "*.html" {
  const text: string;
  export default text;
}
