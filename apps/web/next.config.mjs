/** @type {import('next').NextConfig} */
const isMobileExport = process.env.MOBILE_EXPORT === "1";

const nextConfig = {
  env: {
    NEXT_PUBLIC_APP_MODE: isMobileExport ? "mobile" : "web",
  },
  ...(isMobileExport
    ? { output: "export", trailingSlash: true, images: { unoptimized: true } }
    : { output: "standalone" }),
  reactStrictMode: true,
};

export default nextConfig;
