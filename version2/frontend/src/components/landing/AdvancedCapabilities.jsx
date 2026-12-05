import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, BarChart3, Code2 } from 'lucide-react';

const ACCENT = '#F97316';
const ACCENT_SOFT = 'rgba(249,115,22,0.1)';
const ACCENT_BORDER = 'rgba(249,115,22,0.26)';

const CapabilityRow = ({ icon: Icon, title, description, bullets, visual, reverse }) => {
    const prefersReducedMotion = useReducedMotion();
    return (
        <div className="grid md:grid-cols-2 gap-10 lg:gap-20 items-center mb-20 md:mb-28 last:mb-0 text-left">
            <motion.div
                initial={{ opacity: 0, x: prefersReducedMotion ? 0 : reverse ? 36 : -36 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: '-100px' }}
                transition={{ duration: 0.65, ease: [0.23, 1, 0.32, 1] }}
                className={reverse ? 'md:order-2' : ''}
            >
                <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center mb-6 border"
                    style={{ background: ACCENT_SOFT, borderColor: ACCENT_BORDER, color: ACCENT }}
                >
                    <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-display text-2xl md:text-[32px] font-bold mb-4 text-white tracking-tight text-balance">{title}</h3>
                <p className="text-stone-400 text-[16px] leading-relaxed mb-6 max-w-[52ch]">{description}</p>
                {bullets && (
                    <ul className="space-y-2.5">
                        {bullets.map((item) => (
                            <li key={item} className="flex items-center gap-3 text-stone-300 text-sm">
                                <span className="w-1 h-1 rounded-full shrink-0" style={{ background: ACCENT }} />
                                {item}
                            </li>
                        ))}
                    </ul>
                )}
            </motion.div>
            <motion.div
                initial={{ opacity: 0, x: prefersReducedMotion ? 0 : reverse ? -36 : 36 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: '-100px' }}
                transition={{ duration: 0.65, delay: 0.08, ease: [0.23, 1, 0.32, 1] }}
                className={reverse ? 'md:order-1' : ''}
            >
                {visual}
            </motion.div>
        </div>
    );
};

const visualShell =
    'aspect-[4/3] rounded-3xl border border-white/[0.06] bg-[#121214] relative shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)] overflow-hidden';

const AdvancedCapabilities = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="capabilities" className="py-28 md:py-36 relative overflow-hidden">
            <div
                className="absolute right-0 top-0 w-1/2 h-1/2 rounded-full pointer-events-none"
                style={{ background: 'rgba(249,115,22,0.045)', filter: 'blur(140px)' }}
                aria-hidden="true"
            />
            <div
                className="absolute left-0 bottom-0 w-1/2 h-1/2 rounded-full pointer-events-none"
                style={{ background: 'rgba(249,115,22,0.035)', filter: 'blur(140px)' }}
                aria-hidden="true"
            />

            <div className="container mx-auto px-6 max-w-[1200px] relative z-10">
                <div className="max-w-3xl mb-20 md:mb-28">
                    <motion.h2
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: '-60px' }}
                        transition={{ duration: 0.55, ease: [0.23, 1, 0.32, 1] }}
                        className="section-title mb-6"
                    >
                        Beyond bar charts and generic answers.
                    </motion.h2>
                    <motion.p
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: '-60px' }}
                        transition={{ duration: 0.55, delay: 0.07, ease: [0.23, 1, 0.32, 1] }}
                        className="section-sub"
                    >
                        Signal doesn't just answer. It reasons about the shape of your data and shows its work.
                    </motion.p>
                </div>

                {/* 1 - Automated insights */}
                <CapabilityRow
                    icon={Activity}
                    title="An insight engine that works before you ask"
                    description="The QUIS engine scans your dataset for anomalies, correlations, and segment behavior, then synthesizes findings into an executive summary, flagged with confidence rather than certainty."
                    bullets={['Anomaly detection with confidence intervals', 'Cohort and segment behavior analysis', 'Trend and period-over-period comparison']}
                    reverse={false}
                    visual={
                        <div className={`${visualShell} flex flex-col justify-center p-8`}>
                            <div className="absolute inset-x-0 bottom-0 h-1/2 pointer-events-none" style={{ background: 'linear-gradient(to top, rgba(249,115,22,0.08), transparent)' }} />
                            <div className="space-y-3.5 w-full relative">
                                <div className="h-3.5 w-1/3 bg-white/[0.06] rounded-full" />
                                <div className="h-3.5 w-full bg-white/[0.06] rounded-full" />
                                <div className="h-3.5 w-2/3 bg-white/[0.06] rounded-full" />
                                <div className="flex items-end gap-2.5 h-24 mt-8">
                                    {[40, 70, 45, 90, 60, 100, 55, 80].map((h, i) => (
                                        <div
                                            key={i}
                                            className="flex-1 rounded-t-md relative"
                                            style={{ height: `${h}%`, background: i === 5 ? ACCENT : 'rgba(249,115,22,0.22)' }}
                                        >
                                            {i === 5 && (
                                                <div className="absolute -top-9 left-1/2 -translate-x-1/2 bg-white text-black text-[10px] font-bold py-1 px-2 rounded-md whitespace-nowrap font-mono">
                                                    anomaly +2.1
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    }
                />

                {/* 2 - Chart intelligence */}
                <CapabilityRow
                    icon={BarChart3}
                    title="The right chart, chosen for your data"
                    description="No chart-type dropdown. Signal evaluates your schema, cardinality, and relationships, then recommends the visualization that actually fits: funnel, sunburst, scatter, or time series."
                    bullets={['Schema-aware chart recommendation', 'Semantic type detection (currency, dates, ratios)', 'Consistent styling across every chart']}
                    reverse={true}
                    visual={
                        <div className={`${visualShell} flex items-center justify-center`}>
                            <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(to top right, rgba(249,115,22,0.06), transparent)' }} />
                            <div className="w-3/4 h-3/4 flex gap-4 items-end justify-center relative">
                                {[40, 70, 45, 90, 60, 100].map((h, i) => (
                                    <div
                                        key={i}
                                        className="w-8 rounded-t-md relative flex-shrink-0"
                                        style={{ height: `${h}%`, background: i === 3 ? ACCENT : 'rgba(249,115,22,0.3)' }}
                                    >
                                        {i === 3 && (
                                            <div className="absolute -top-10 left-1/2 -translate-x-1/2 bg-white text-black text-[10px] font-bold py-1 px-2 rounded-md whitespace-nowrap">
                                                Recommended: bar
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    }
                />

                {/* 3 - Show your work */}
                <CapabilityRow
                    icon={Code2}
                    title="Every answer shows its work"
                    description="Each insight carries the metric definition it used, the SQL that produced it, and the row counts behind it. Analysts can audit, copy, and refine, or hand the SQL to the built-in editor."
                    bullets={['SQL provenance on every answer', 'Full SQL editor with history and sharing', 'Metric definitions you edit once, used everywhere']}
                    reverse={false}
                    visual={
                        <div className={`${visualShell} flex flex-col`}>
                            <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between">
                                <div className="flex items-center gap-2.5">
                                    <div className="flex gap-1.5">
                                        <div className="w-2.5 h-2.5 rounded-full bg-white/[0.08]" />
                                        <div className="w-2.5 h-2.5 rounded-full bg-white/[0.08]" />
                                        <div className="w-2.5 h-2.5 rounded-full bg-white/[0.08]" />
                                    </div>
                                    <span className="text-[10px] text-stone-500 font-mono ml-2">query_1024.sql</span>
                                </div>
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full font-mono" style={{ background: ACCENT_SOFT, color: ACCENT }}>verified</span>
                            </div>
                            <div className="flex-1 p-5 font-mono text-[12px] leading-relaxed text-stone-300 overflow-hidden">
                                <div><span style={{ color: ACCENT }}>SELECT</span> date_trunc('day', created_at) <span style={{ color: ACCENT }}>AS</span> day,</div>
                                <div className="pl-4"><span style={{ color: ACCENT }}>SUM</span>(net_revenue) <span style={{ color: ACCENT }}>AS</span> revenue</div>
                                <div><span style={{ color: ACCENT }}>FROM</span> orders</div>
                                <div><span style={{ color: ACCENT }}>WHERE</span> status = 'paid'</div>
                                <div><span style={{ color: ACCENT }}>GROUP BY</span> 1 <span style={{ color: ACCENT }}>ORDER BY</span> day</div>
                                <div className="mt-4 pt-3 border-t border-white/[0.06] text-stone-500 text-[11px]">
                                    <span className="text-emerald-500">✓</span> 1,284,302 rows · net_revenue = "revenue − refunds" <span className="text-stone-600">(your definition)</span>
                                </div>
                            </div>
                        </div>
                    }
                />
            </div>
        </section>
    );
};

export default AdvancedCapabilities;
