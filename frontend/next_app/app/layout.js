import "./globals.css";
import Nav from "../components/Nav";

export const metadata = {
  title: "DistriMin Web Console",
  description: "Role-aware retail and distribution operations console",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        {children}
      </body>
    </html>
  );
}
