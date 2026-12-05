import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Database, MessageSquareText, BrainCircuit } from 'lucide-react';

const ACCENT = '#F97316';

const steps = [
    {
        icon: Database,
        numeral: '01',
        verb: 'Connect',
        title: 'Connect data',
        description: 'Upload a CSV or Excel file, import a Google Sheet, or connect Postgres, MySQL, MongoDB, Supabase, and more.',
    },
    {
        icon: MessageSquareText,
        numeral: '02',
        verb: 'Ask',
        title: 'Ask in plain English',
        description: '"What dropped conversion on Tuesday?" Signal writes the SQL, runs it on DuckDB, and charts the answer, showing its work.',
    },
    {
        icon: BrainCircuit,
        numeral: '03',
        verb: 'Teach',
        title: 'Teach it once',
        description: 'Correct anything. The belief store learns your metric definitions and terminology, so accuracy compounds with every conversation.',
    },
];

const HowItWorks = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="how-it-works" className="py-28 md:py-36 border-y border-white/[0.05] bg-white/[0.012] relative overflow-hidden">
            <div className="container mx-auto px-6 max-w-[1200px]">
                <div className="max-w-3xl mb-16 md:mb-20">
                    <motion.h2
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, delay: 0.07, ease: [0.23, 1, 0.32, 1] }}
                        viewport={{ once: true, margin: '-60px' }}
                        className="section-title mb-6"
                    >
                        From raw data to shared understanding.
                    </motion.h2>
                    <motion.p
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, delay: 0.14, ease: [0.23, 1, 0.32, 1] }}
                        viewport={{ once: true, margin: '-60px' }}
                        className="section-sub"
                    >
                        Three steps. No setup week. No re-explaining your business to a chatbot.
                    </motion.p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 relative">
                    {/* Connecting line */}
                    <div className="hidden md:block absolute top-10 left-[18%] right-[18%] h-px bg-white/[0.07]" aria-hidden="true">
                        <motion.div
                            initial={{ scaleX: 0 }}
                            whileInView={{ scaleX: 1 }}
                            viewport={{ once: true, margin: '-100px' }}
                            transition={{ duration: 1.4, delay: 0.3, ease: 'easeInOut' }}
                            className="h-full origin-left"
                            style={{ background: ACCENT }}
                        />
                    </div>

                    {steps.map((step, i) => {
                        const Icon = step.icon;
                        return (
                            <motion.div
                                key={step.numeral}
                                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 24 }}
                                whileInView={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.55, delay: prefersReducedMotion ? 0 : i * 0.08, ease: [0.23, 1, 0.32, 1] }}
                                viewport={{ once: true, margin: '-60px' }}
                                className="relative z-10 rounded-3xl border border-white/[0.06] bg-[#121214] p-8 text-left hover:border-white/[0.12] hover:bg-[#151518] transition-colors"
                            >
                                <div className="flex items-start justify-between mb-8">
                                    <div
                                        className="w-11 h-11 rounded-xl border flex items-center justify-center"
                                        style={{ background: 'rgba(249,115,22,0.08)', borderColor: 'rgba(249,115,22,0.26)', color: ACCENT }}
                                    >
                                        <Icon className="w-5 h-5" aria-hidden="true" />
                                    </div>
                                    <span className="font-display text-4xl font-bold tracking-tight text-white/[0.08] select-none" aria-hidden="true">
                                        {step.numeral}
                                    </span>
                                </div>
                                <p className="font-mono text-[10px] uppercase tracking-[0.2em] mb-2" style={{ color: ACCENT }}>{step.verb}</p>
                                <h3 className="font-display text-xl font-bold text-white mb-3 tracking-tight">{step.title}</h3>
                                <p className="text-stone-400 text-[15px] leading-relaxed text-balance">{step.description}</p>
                            </motion.div>
                        );
                    })}
                </div>
            </div>
        </section>
    );
};

export default HowItWorks;
