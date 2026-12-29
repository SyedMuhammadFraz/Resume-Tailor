import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["pdfkit", "mammoth", "unpdf", "docx"],
  poweredByHeader: false,
  devIndicators: false,
};

export default config;
