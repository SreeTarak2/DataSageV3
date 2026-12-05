import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, BookMarked, FileSearch, RefreshCcw } from 'lucide-react';

const ACCENT = '#F97316';
const ACCENT_SOFT = 'rgba(249,115,22,0.08)';
const ACCENT_BORDER = 'rgba(249,115,22,0.24)';

const ProofCard = ({ icon: Icon, title, description, children, index }) => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <motion.div
            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: prefersReducedMotion ? 0 : index * 0.08, ease: [0.23, 1, 0.32, 1] }}
            viewport={{ once: true, margin: '-60px' }}
            className="rounded-3xl border border-white/[0.06] bg-[#121214] p-7 flex flex-col gap-5 text-left hover:border-white/[0.12] hover:bg-[#151518] transition-colors"
        >
            <div className="flex items-center gap-3.5">
                <div
                    className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
                    style={{ background: ACCENT_SOFT, borderColor: ACCENT_BORDER, color: ACCENT }}
                >
                    <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-bold text-white tracking-tight">{title}</h3>
            </div>
            <p className="text-sm text-stone-400 leading-relaxed">{description}</p>
            {children}
        </motion.div>
    );
};

const ProofSection = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="proof" className="py-28 md:py-36 border-y border-white/[0.05] bg-white/[0.012]">
            <div className="container mx-auto px-6 max-w-[1200px] relative z-10">
                <div className="max-w-3xl mb-16 md:mb-20">
                    <motion.div
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, ease: [0.23, 1, 0.32, 1] }}
                        viewport={{ once: true, margin: '-60px' }}
                        className="section-eyebrow mb-5"
                    >
                        Proof, not promises
                    </motion.div>
                    <motion.h2
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, delay: 0.07, ease: [0.23, 1, 0.32, 1] }}
                        viewport={{ once: true, margin: '-60px' }}
                        className="section-title mb-6"
                    >
                        You don't have to take our word for it.
                    </motion.h2>
                    <motion.p
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, delay: 0.14, ease: [0.23, 1, 0.32, 1] }}
                        viewport={{ once: true, margin: '-60px' }}
                        className="section-sub"
                    >
                        The AI-analytics market is full of confident wrong answers. Here is exactly how Signal
                        earns trust: machinery you can audit, not copy we made up.
                    </motion.p>
                </div>

                <div className="grid md:grid-cols-3 gap-5">
                    {/* 1 - Correction loop */}
                    <ProofCard
                        icon={RefreshCcw}
                        title="Corrections compound"
                        description="Teach it once and the belief store keeps the lesson, across sessions and for your whole team."
                        index={0}
                    >
                        <div className="rounded-2xl border border-white/[0.06] bg-[#0D0D0F] p-4 space-y-3 text-[12px]">
                            <div className="flex items-start gap-2.5">
                                <div className="w-5 h-5 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-[9px] text-stone-400 shrink-0 mt-0.5">U</div>
                                <p className="text-stone-300 leading-relaxed">"Revenue was $112k, but that includes refunds. Use net."</p>
                            </div>
                            <div className="pl-7">
                                <p className="text-stone-500 text-[11px] italic">Saved to belief store. Applies to all future answers.</p>
                            </div>
                            <div className="flex items-start gap-2.5 pt-3 border-t border-white/[0.06]">
                                <div className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] text-white shrink-0 mt-0.5" style={{ background: ACCENT }}>S</div>
                                <p className="text-stone-300 leading-relaxed">"Net revenue last quarter: <span className="text-white font-semibold">$98,410</span>, using net, per your definition."</p>
                            </div>
                        </div>
                    </ProofCard>

                    {/* 2 - Governed metrics */}
                    <ProofCard
                        icon={BookMarked}
                        title="Definitions you control"
                        description="Your team's metric definitions live in one place, not in a model's hidden weights."
                        index={1}
                    >
                        <div className="rounded-2xl border border-white/[0.06] bg-[#0D0D0F] p-4 space-y-2 text-[12px]">
                            {[
                                { name: 'Net Revenue', def: 'revenue − refunds' },
                                { name: 'Active Customer', def: 'paid & active in 30d' },
                                { name: 'Conversion Rate', def: 'signups / sessions' },
                            ].map((m) => (
                                <div key={m.name} className="flex items-center justify-between gap-3 py-2 border-b border-white/[0.05] last:border-0">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: ACCENT }} />
                                        <span className="text-stone-200 font-medium truncate">{m.name}</span>
                                    </div>
                                    <span className="text-stone-500 font-mono text-[11px] shrink-0">{m.def}</span>
                                </div>
                            ))}
                            <p className="pt-2 text-[11px] text-stone-500 italic leading-relaxed">
                                Stored per workspace. Every future answer uses the same definition.
                            </p>
                        </div>
                    </ProofCard>

                    {/* 3 - Show your work */}
                    <ProofCard
                        icon={FileSearch}
                        title="Answers show their work"
                        description="Every number carries the SQL, the metric definition, and the row count behind it."
                        index={2}
                    >
                        <div className="rounded-2xl border border-white/[0.06] bg-[#0D0D0F] p-4 text-[12px] font-mono text-stone-300 space-y-1.5">
                            <div><span style={{ color: ACCENT }}>SELECT</span> region, <span style={{ color: ACCENT }}>SUM</span>(net_revenue)</div>
                            <div><span style={{ color: ACCENT }}>FROM</span> orders <span style={{ color: ACCENT }}>WHERE</span> status='paid'</div>
                            <div><span style={{ color: ACCENT }}>GROUP BY</span> region</div>
                            <div className="pt-3 mt-2 border-t border-white/[0.06] text-stone-500">
                                ✓ The SQL you see is the SQL that ran, definition: <span className="text-stone-300">net_revenue</span>
                            </div>
                            <div className="text-stone-500">
                                ✓ Query, result, and audit entry stored with the answer
                            </div>
                        </div>
                    </ProofCard>
                </div>

                <div className="mt-14 text-center">
                    <p className="text-sm text-stone-500 max-w-lg mx-auto leading-relaxed">
                        No invented logos, no placeholder quotes. When we have customers to brag about, we'll show you, with their permission and their numbers.
                    </p>
                </div>
            </div>
        </section>
    );
};

export default ProofSection;
