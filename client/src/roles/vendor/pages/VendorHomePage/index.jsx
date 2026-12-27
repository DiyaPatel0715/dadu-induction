import { useAuth } from '../../../../shared/hooks/useAuth.jsx';
import './VendorHomePage.css';

export function VendorHomePage() {
  const { user } = useAuth();
  return (
    <main className="pearl-shell vendor-home">
      <section className="pearl-panel">
        <p className="vendor-kicker">Vendor Workspace</p>
        <h1>{user.name}</h1>
        <p className="vendor-copy">
          Role verified on server: <strong>{user.role}</strong> ({user.email}).
        </p>
        <p className="vendor-copy">
          Menu editor, server-priced order terminal, and single-use QR coupon redemption arrive in Stage 5.
        </p>
      </section>
    </main>
  );
}
