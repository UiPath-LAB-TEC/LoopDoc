/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  assetPrefix: './',
  images: {
    unoptimized: true,
  },
  webpack: (config) => {
    // pdfjs-dist requires canvas as optional peer dep — ignore it
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
