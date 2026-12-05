import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
    MessageSquareText,
    LayoutDashboard,
    Database,
    Activity,
    BrainCircuit,
    ShieldCheck,
    CheckCircle2,
} from 'lucide-react';

const ACCENT = '#F97316';
const ACCENT_SOFT = 'rgba(249,115,22,0.08)';
const ACCENT_BORDER = 'rgba(249,115,22,0.26)';

const reveal = (index, prefersReducedMotion) => ({
    initial: { opacity: 0, y: prefersReducedMotion ? 0 : 22 },
    whileInView: { opacity: 1, y: 0 },
    transition: { duration: 0.55, delay: prefersReducedMotion ? 0 : index * 0.07, ease: [0.23, 1, 0.32, 1] },
    viewport: { once: true, margin: '-60px' },
});

const cardBase =
    'relative overflow-hidden rounded-3xl border border-white/[0.06] bg-[#121214] p-7 md:p-8 flex flex-col text-left transition-colors duration-300 hover:border-white/[0.12] hover:bg-[#151518]';

const iconTile =
    'w-10 h-10 flex items-center justify-center mb-5 rounded-xl border transition-transform duration-300 group-hover:-translate-y-0.5';

const FeatureCard = ({ icon: Icon, tag, title, description, className = '', index, children }) => {
    const prefersReducedMotion = useReducedMotion();
    return (
        <motion.div {...reveal(index, prefersReducedMotion)} className={`${cardBase} group ${className}`}>
            <div className={iconTile} style={{ background: ACCENT_SOFT, borderColor: ACCENT_BORDER, color: ACCENT }}>
                <Icon className="w-5 h-5" aria-hidden="true" />
            </div>
            {tag && (
                <div className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.18em]" style={{ color: ACCENT }}>
                    {tag}
                </div>
            )}
            <h3 className="font-display text-xl font-bold text-white mb-2.5 tracking-tight">{title}</h3>
            <p className="text-stone-400 text-[15px] leading-relaxed text-balance">{description}</p>
            {children && <div className="mt-6 flex-1 flex flex-col justify-end">{children}</div>}
        </motion.div>
    );
};

const FeatureBento = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="features" className="py-28 md:py-36 relative">
            <div className="container mx-auto px-6 max-w-[1200px]">
                <div className="max-w-3xl mb-16 md:mb-20">
                    <motion.div {...reveal(0, prefersReducedMotion)} className="section-eyebrow mb-5">
                        The platform
                    </motion.div>
                    <motion.h2 {...reveal(1, prefersReducedMotion)} className="section-title mb-6">
                        Everything between your data and a decision.
                    </motion.h2>
                    <motion.p {...reveal(2, prefersReducedMotion)} className="section-sub">
                        No dashboards to wire by hand. No SQL to memorize. No context to re-explain every week.
                    </motion.p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
                    {/* AI chat - hero cell with live chat mockup */}
                    <FeatureCard
                        icon={MessageSquareText}
                        tag="AI chat"
                        title="Ask in plain English. Get answers with receipts."
                        description="Chat with your data and watch the answer stream in, along with the SQL behind it. Every number cites its definition, so trust is automatic."
                        className="md:col-span-4 md:row-span-2"
                        index={0}
                    >
                        <div className="rounded-2xl border border-white/[0.06] bg-[#0D0D0F] p-4 space-y-3">
                            <div className="flex justify-end">
                                <p className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-[12px] leading-relaxed text-white" style={{ background: ACCENT_SOFT, border: `1px solid ${ACCENT_BORDER}` }}>
                                    What was net revenue last quarter, by region?
                                </p>
                            </div>
                            <div className="flex justify-start">
                                <div className="max-w-[90%] rounded-2xl rounded-bl-md px-4 py-2.5 text-[12px] leading-relaxed text-stone-300 bg-white/[0.03] border border-white/[0.06]">
                                    <p>Net revenue Q3: <span className="text-white font-semibold">$98,410</span> across 4 regions.</p>
                                    <p className="mt-2 flex items-center gap-1.5 text-[10px] text-stone-500">
                                        <CheckCircle2 className="w-3 h-3" style={{ color: ACCENT }} />
                                        SQL shown · definition "net = revenue minus refunds" (yours)
                                    </p>
                                </div>
                            </div>
                        </div>
                    </FeatureCard>

                    {/* Dashboards - mini chart */}
                    <FeatureCard
                        icon={LayoutDashboard}
                        tag="Dashboards"
                        title="One-click executive dashboards"
                        description="KPIs, charts, and trends generated from your data, then fine-tuned by asking."
                        className="md:col-span-2"
                        index={1}
                    >
                        <div className="flex items-end gap-1.5 h-16">
                            {[35, 55, 40, 70, 50, 85, 62, 100].map((h, i) => (
                                <div
                                    key={i}
                                    className="flex-1 rounded-t-[3px]"
                                    style={{ height: `${h}%`, background: i === 7 ? ACCENT : 'rgba(255,255,255,0.1)' }}
                                />
                            ))}
                        </div>
                    </FeatureCard>

                    {/* Connectors - chips */}
                    <FeatureCard
                        icon={Database}
                        tag="Connectors"
                        title="Connect where your data lives"
                        description="Files, sheets, and live databases, plus a dlt-powered catalog for SaaS sources."
                        className="md:col-span-2"
                        index={2}
                    >
                        <div className="flex flex-wrap gap-1.5">
                            {['Postgres', 'MySQL', 'MongoDB', 'Supabase', 'Sheets', 'Stripe', 'Zendesk'].map((c) => (
                                <span key={c} className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.07] text-[10px] font-medium text-stone-400">
                                    {c}
                                </span>
                            ))}
                        </div>
                    </FeatureCard>

                    {/* Insight engine - anomaly sparkline */}
                    <FeatureCard
                        icon={Activity}
                        tag="Insight engine"
                        title="Anomalies found before you ask"
                        description="The QUIS engine scans for outliers and correlations, flagged with confidence intervals instead of confident guesses."
                        className="md:col-span-2"
                        index={3}
                    >
                        <div className="relative flex items-end gap-1.5 h-16">
                            {[40, 70, 45, 90, 60, 100, 55, 80].map((h, i) => (
                                <div
                                    key={i}
                                    className="flex-1 rounded-t-[3px] relative"
                                    style={{ height: `${h}%`, background: i === 5 ? ACCENT : 'rgba(249,115,22,0.22)' }}
                                >
                                    {i === 5 && (
                                        <span className="absolute -top-7 left-1/2 -translate-x-1/2 bg-white text-black text-[9px] font-bold py-0.5 px-1.5 rounded-md whitespace-nowrap font-mono">
                                            +2.1 sigma
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    </FeatureCard>

                    {/* Memory - wide cell with correction loop */}
                    <FeatureCard
                        icon={BrainCircuit}
                        tag="Memory"
                        title="It remembers how you define things"
                        description="Correct an answer once and every future answer uses your definition. Context compounds with each conversation."
                        className="md:col-span-4"
                        index={4}
                    >
                        <div className="flex flex-col sm:flex-row gap-3">
                            <div className="flex-1 rounded-xl border border-white/[0.06] bg-[#0D0D0F] px-4 py-3">
                                <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-stone-500 mb-1">You correct</p>
                                <p className="text-[12px] text-stone-300">"Revenue means net, not bookings."</p>
                            </div>
                            <div className="flex items-center justify-center text-stone-600 font-mono text-lg" aria-hidden="true">&rarr;</div>
                            <div className="flex-1 rounded-xl px-4 py-3" style={{ background: ACCENT_SOFT, border: `1px solid ${ACCENT_BORDER}` }}>
                                <p className="text-[10px] font-mono uppercase tracking-[0.14em] mb-1" style={{ color: ACCENT }}>Signal learns</p>
                                <p className="text-[12px] text-stone-200">Saved to the belief store. Applied to every future answer, team-wide.</p>
                            </div>
                        </div>
                    </FeatureCard>

                    {/* Security - full-width strip */}
                    <motion.div
                        {...reveal(5, prefersReducedMotion)}
                        className="md:col-span-6 flex flex-col sm:flex-row sm:items-center gap-5 rounded-3xl border border-white/[0.06] bg-[#121214] px-7 py-6 text-left hover:border-white/[0.12] transition-colors"
                    >
                        <div className={iconTile + ' mb-0 shrink-0'} style={{ background: ACCENT_SOFT, borderColor: ACCENT_BORDER, color: ACCENT }}>
                            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="flex-1">
                            <h3 className="font-display text-lg font-bold text-white tracking-tight">Your data stays yours</h3>
                            <p className="text-stone-400 text-sm leading-relaxed">
                                PII detection and redaction, encrypted credentials at rest, and your data is never used to train public models.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-stone-500">
                            <span>SOC 2 practices</span>
                            <span>PII redaction</span>
                            <span>No training on your data</span>
                        </div>
                    </motion.div>
                </div>
            </div>
        </section>
    );
};

export default FeatureBento;
