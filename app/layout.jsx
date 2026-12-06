import './style.css';
export const metadata = {
  title: 'Lead Inbox — CRM Resilience Demo',
  description: 'A live walkthrough of keeping customer enquiries safe when a CRM is unavailable.',
};
export default function RootLayout({children}) {
  return <html lang="en"><body>{children}</body></html>;
}
