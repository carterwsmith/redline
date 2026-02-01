import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const customFont = localFont({
	src: [
		{
			path: "../fonts/stratum-reg.ttf",
			weight: "400",
			style: "normal",
		},
		{
			path: "../fonts/stratum-bold.ttf",
			weight: "700",
			style: "normal",
		},
	],
	variable: "--font-custom",
	display: "swap",
});

export const metadata: Metadata = {
	title: "REDLINE",
	description: "Athlete intelligence",
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en">
			<head>
				<link rel="icon" href="/favicon.svg" type="image/svg+xml"></link>
			</head>
			<body className={`${customFont.variable} antialiased`}>{children}</body>
		</html>
	);
}
