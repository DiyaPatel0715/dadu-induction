import { NeedHelpButton } from './NeedHelpButton.jsx';
import './Footer.css';

/** Shared site footer shown on every page (public, login, role dashboards, error pages). */
export function Footer() {
  return (
    <footer className="pearl-footer">
      <div className="pearl-footer-inner">
        <span className="pearl-footer-brand">PEARL 2027 · BITS Pilani Hyderabad</span>
        <div className="pearl-footer-right">
          <span className="pearl-footer-contact">
            Contact:{' '}
            <a href="mailto:pearl@bits-hyderabad.com" className="pearl-footer-link">
              pearl@bits-hyderabad.com
            </a>
          </span>
          <NeedHelpButton />
        </div>
      </div>
    </footer>
  );
}
