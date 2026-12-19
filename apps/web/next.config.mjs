/** @type {import('next').NextConfig} */
const isMobileExport = process.env.MOBILE_EXPORT === "1";

const nextConfig = {
  ...(isMobileExport ? { output: "export", images: { unoptimized: true } } : { output: "standalone" }),
  reactStrictMode: true,
};

export default nextConfig;
