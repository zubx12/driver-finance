import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
});

const nextConfig: import('next').NextConfig = {
  allowedDevOrigins: ['192.168.110.46', '192.168.*.*', '127.0.0.1'],
  turbopack: {}
};

export default withPWA(nextConfig);
