import React from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import Logo from '../common/Logo';
import { ArrowRight } from 'lucide-react';

const ACCENT = '#F97316';

export const Footer = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <footer className="lp-footer text-[var(--text-primary)]">
            <div className="lp-wrapper flex flex-col gap-y-12">

                {/* Final CTA */}
                <motion.div
                    initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 28 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: '-80px' }}
                    transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                    className="relative overflow-hidden rounded-[2rem] border border-white/[0.08] bg-[#121214] p-10 md:p-16 text-center"
                >
                    <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ background: 'radial-gradient(ellipse 70% 90% at 50% -20%, rgba(249,115,22,0.16), transparent 65%)' }}
                        aria-hidden="true"
                    />

                    <div className="relative z-10 max-w-2xl mx-auto">
                        <h2 className="font-display text-3xl md:text-[44px] font-bold tracking-[-0.03em] text-white mb-4 leading-[1.08] text-balance">
                            Ready to stop re-explaining your data?
                        </h2>
                        <p className="text-[15px] md:text-base text-stone-400 mb-9 leading-relaxed max-w-lg mx-auto">
                            Connect your data, teach Signal once, and watch every answer get smarter.
                        </p>

                        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                            <Link to="/register" className="w-full sm:w-auto">
                                <span className="lp-btn lp-btn-primary w-full sm:w-auto">
                                    Start free
                                    <span className="btn-arrow-circle"><ArrowRight className="w-4 h-4" /></span>
                                </span>
                            </Link>
                            <Link to="/demo" className="w-full sm:w-auto">
                                <span className="lp-btn lp-btn-ghost w-full sm:w-auto">Book a demo</span>
                            </Link>
                        </div>
                    </div>
                </motion.div>

                {/* Link grid */}
                <div className="lp-footer-grid py-4">
                    {/* Brand */}
                    <div className="flex flex-col justify-between gap-6">
                        <div>
                            <Link to="/" className="inline-block mb-4">
                                <Logo size={24} showText={true} />
                            </Link>
                            <p className="text-xs text-stone-400 leading-relaxed max-w-[240px]">
                                Context-aware AI analytics. Every correction teaches the system; every insight compounds.
                            </p>
                        </div>
                    </div>

                    {/* Product */}
                    <div>
                        <h4>Product</h4>
                        <ul>
                            <li><Link to="/features">Features</Link></li>
                            <li><Link to="/pricing">Pricing</Link></li>
                            <li><Link to="/#how-it-works">How it works</Link></li>
                            <li><Link to="/demo">Book a demo</Link></li>
                        </ul>
                    </div>

                    {/* Resources */}
                    <div>
                        <h4>Resources</h4>
                        <ul>
                            <li><Link to="/docs">Docs</Link></li>
                            <li><Link to="/blog">Blog</Link></li>
                            <li><Link to="/docs#api">API reference</Link></li>
                            <li><Link to="/docs#security">Security</Link></li>
                        </ul>
                    </div>

                    {/* Get started */}
                    <div>
                        <h4>Get started</h4>
                        <ul>
                            <li><Link to="/register">Create account</Link></li>
                            <li><Link to="/login">Sign in</Link></li>
                            <li><Link to="/pricing">Plans</Link></li>
                        </ul>
                    </div>

                    {/* Legal */}
                    <div>
                        <h4>Legal</h4>
                        <ul>
                            <li><Link to="/docs#security">Privacy</Link></li>
                            <li><Link to="/docs#security">Terms</Link></li>
                            <li><Link to="/docs#security">Security</Link></li>
                        </ul>
                    </div>
                </div>

                {/* Bottom */}
                <div className="pt-8 border-t border-white/[0.05] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-500">
                    <p>© {new Date().getFullYear()} Signal. All rights reserved.</p>
                    <p className="font-mono text-[11px]">Built with DuckDB, ChromaDB &amp; OpenRouter</p>
                </div>
            </div>
        </footer>
    );
};
