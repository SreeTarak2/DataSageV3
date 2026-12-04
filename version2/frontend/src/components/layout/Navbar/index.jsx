import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownRight,
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  FileText,
  Layers3,
  Menu,
  MessageSquareText,
  PanelTop,
  PlugZap,
  X,
} from 'lucide-react';
import Logo from '../../common/Logo';
import './Navbar.css';

const productItems = [
  { icon: MessageSquareText, label: 'AI Analyst', desc: 'Ask questions and get grounded answers.', href: '/features' },
  { icon: BarChart3, label: 'Dashboards', desc: 'Explore metrics, charts, and trends.', href: '/features' },
  { icon: PlugZap, label: 'Data connections', desc: 'Bring files and databases together.', href: '/features' },
  { icon: Layers3, label: 'How it works', desc: 'From raw data to clear answers.', href: '/#how-it-works' },
];

const resourceItems = [
  { icon: BookOpen, label: 'Documentation', desc: 'Guides to getting started.', href: '/docs' },
  { icon: FileText, label: 'From the Signal team', desc: 'Ideas and product updates.', href: '/blog' },
  { icon: CircleHelp, label: 'See Signal in action', desc: 'Explore the interactive demo.', href: '/demo' },
];

const Navbar = () => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState(null);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const location = useLocation();
  const navRef = useRef(null);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 12);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    setIsMobileOpen(false);
    setActiveDropdown(null);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (navRef.current && !navRef.current.contains(event.target)) setActiveDropdown(null);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setActiveDropdown(null);
        setIsMobileOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!isMobileOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [isMobileOpen]);

  const isCurrent = (href) => href.startsWith('/#')
    ? location.pathname === '/' && location.hash === href.slice(1)
    : location.pathname === href || location.pathname.startsWith(`${href}/`);

  const renderDropdown = (kind, title, description, items, ctaLabel, ctaHref) => (
    <AnimatePresence>
      {activeDropdown === kind && (
        <motion.div
          key={kind}
          className={`nav-mega-menu nav-mega-menu-${kind}`}
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.985 }}
          transition={{ duration: 0.18, ease: [0.2, 0.7, 0.2, 1] }}
          onMouseEnter={() => setActiveDropdown(kind)}
          onMouseLeave={() => setActiveDropdown(null)}
        >
          <div className="nav-mega-aside">
            <span className="nav-menu-eyebrow">{kind === 'product' ? 'Signal platform' : 'Explore Signal'}</span>
            <h2>{title}</h2>
            <p>{description}</p>
            <Link to={ctaHref} className="nav-menu-cta" onClick={() => setActiveDropdown(null)}>
              {ctaLabel}<ArrowRight size={14} />
            </Link>
            <div className="nav-menu-decoration" aria-hidden="true"><ArrowDownRight size={24} /></div>
          </div>
          <div className="nav-menu-items">
            {items.map(({ icon: Icon, label, desc, href }) => (
              <Link
                key={label}
                to={href}
                className={`nav-menu-item ${isCurrent(href) ? 'is-current' : ''}`}
                onClick={() => setActiveDropdown(null)}
              >
                <span className="nav-menu-icon"><Icon size={17} /></span>
                <span className="nav-menu-copy"><span className="nav-menu-label">{label}</span><span className="nav-menu-desc">{desc}</span></span>
                {isCurrent(href) && <Check className="nav-menu-check" size={14} />}
              </Link>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <header className={`navbar-wrapper ${isScrolled ? 'scrolled' : ''}`} ref={navRef}>
        <div className="navbar-container">
          <Link to="/" className="nav-logo" aria-label="Signal home">
            <Logo size={30} showText />
          </Link>

          <nav className="nav-main-links" aria-label="Main navigation">
            <div className="nav-menu-group">
              <button
                type="button"
                className={`nav-link-item nav-menu-trigger ${activeDropdown === 'product' ? 'active' : ''} ${isCurrent('/features') ? 'is-current' : ''}`}
                aria-expanded={activeDropdown === 'product'}
                aria-haspopup="true"
                onClick={() => setActiveDropdown(activeDropdown === 'product' ? null : 'product')}
                onMouseEnter={() => setActiveDropdown('product')}
              >
                Product <ChevronDown size={14} className="nav-chevron" />
              </button>
              {renderDropdown('product', 'Make data useful.', 'A workspace for clear answers, dependable metrics, and analysis that gets better with context.', productItems, 'Explore the platform', '/features')}
            </div>

            <Link to="/pricing" className={`nav-link-item ${isCurrent('/pricing') ? 'is-current' : ''}`}>Pricing</Link>

            <div className="nav-menu-group">
              <button
                type="button"
                className={`nav-link-item nav-menu-trigger ${activeDropdown === 'resources' ? 'active' : ''} ${isCurrent('/docs') || isCurrent('/blog') || isCurrent('/demo') ? 'is-current' : ''}`}
                aria-expanded={activeDropdown === 'resources'}
                aria-haspopup="true"
                onClick={() => setActiveDropdown(activeDropdown === 'resources' ? null : 'resources')}
                onMouseEnter={() => setActiveDropdown('resources')}
              >
                Resources <ChevronDown size={14} className="nav-chevron" />
              </button>
              {renderDropdown('resources', 'Learn at your pace.', 'Find a quick product tour, practical guides, and notes from the team.', resourceItems, 'Open documentation', '/docs')}
            </div>
          </nav>

          <div className="nav-actions">
            <Link to="/login" className="btn-signin">Sign in</Link>
            <Link to="/register" className="btn-start">Start free <span className="btn-arrow-circle"><ArrowRight size={13} /></span></Link>
          </div>

          <button
            type="button"
            className={`mobile-trigger ${isMobileOpen ? 'is-open' : ''}`}
            aria-label={isMobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={isMobileOpen}
            aria-controls="signal-mobile-navigation"
            onClick={() => setIsMobileOpen(!isMobileOpen)}
          >
            {isMobileOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
      </header>

      <AnimatePresence>
        {isMobileOpen && (
          <motion.div
            id="signal-mobile-navigation"
            className="mobile-panel"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            <div className="mobile-panel-topline"><span>Navigate</span><span className="mobile-panel-status"><span /> Signal platform</span></div>
            <div className="mobile-card">
              <Link to="/features" className={`mobile-nav-item ${isCurrent('/features') ? 'is-current' : ''}`}><span><PanelTop size={17} />Product &amp; features</span><ArrowRight size={16} /></Link>
              <Link to="/#how-it-works" className={`mobile-nav-item ${isCurrent('/#how-it-works') ? 'is-current' : ''}`}><span><Layers3 size={17} />How it works</span><ArrowRight size={16} /></Link>
              <Link to="/pricing" className={`mobile-nav-item ${isCurrent('/pricing') ? 'is-current' : ''}`}><span><BarChart3 size={17} />Pricing</span><ArrowRight size={16} /></Link>
              <Link to="/docs" className={`mobile-nav-item ${isCurrent('/docs') ? 'is-current' : ''}`}><span><BookOpen size={17} />Documentation</span><ArrowRight size={16} /></Link>
              <Link to="/blog" className={`mobile-nav-item ${isCurrent('/blog') ? 'is-current' : ''}`}><span><FileText size={17} />Blog</span><ArrowRight size={16} /></Link>
              <Link to="/demo" className={`mobile-nav-item ${isCurrent('/demo') ? 'is-current' : ''}`}><span><CircleHelp size={17} />Interactive demo</span><ArrowRight size={16} /></Link>
            </div>
            <div className="mobile-panel-actions">
              <Link to="/login" className="mobile-signin">Already have an account? <strong>Sign in</strong></Link>
              <Link to="/register" className="mobile-start">Start free <ArrowRight size={16} /></Link>
            </div>
            <div className="mobile-panel-foot"><span>Thoughtful analytics, built for the whole team.</span><span>© Signal</span></div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Navbar;
