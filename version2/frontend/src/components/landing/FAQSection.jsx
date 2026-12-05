import React, { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Plus } from 'lucide-react';

const ACCENT = '#F97316';

const faqs = [
    {
        question: "What data sources can I connect?",
        answer: "Upload CSV, Excel, or import a Google Sheet. Or connect live databases: Postgres, MySQL, MongoDB, Supabase, and Google Sheets, with more connectors (including dlt-powered sources like Stripe, Zendesk, and Shopify) in the pipeline.",
    },
    {
        question: "Do I need to know SQL or Python?",
        answer: "No. You ask questions in plain English and Signal writes the SQL. Analysts who want to see, edit, or reuse the SQL get a full SQL editor with history, sharing, and export.",
    },
    {
        question: "How does Signal get more accurate over time?",
        answer: "Every correction you make is stored in a belief store: your metric definitions, terminology, and preferences. Future answers use that context automatically, so the system compounds what your team knows instead of forgetting it between sessions.",
    },
    {
        question: "How do I know the answers are right?",
        answer: "Every answer shows its work: the metric definition used, the SQL that produced it, and the row counts behind it. Deterministic KPIs and confidence intervals are computed from your data, not guessed by the model.",
    },
    {
        question: "Is my data secure?",
        answer: "Yes. We detect and redact PII, encrypt database credentials at rest, and your data is never used to train public models. Role-based access and audit logging are available for teams.",
    },
    {
        question: "What AI models power the answers?",
        answer: "Signal routes each question to the best model for the job via OpenRouter, from lightweight streaming models for chat to deep-reasoning models for complex analysis, with per-user daily budgets so costs stay predictable.",
    },
];

const FAQSection = () => {
    const [openIndex, setOpenIndex] = useState(0);
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="faq" className="py-28 md:py-36">
            <div className="container mx-auto px-6 max-w-[1100px]">
                <div className="grid md:grid-cols-[1fr_1.5fr] gap-12 md:gap-20 items-start">
                    {/* Sticky header */}
                    <div className="md:sticky md:top-32 text-left">
                        <motion.h2
                            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true, margin: '-60px' }}
                            transition={{ duration: 0.55, ease: [0.23, 1, 0.32, 1] }}
                            className="section-title mb-5"
                        >
                            Questions, answered.
                        </motion.h2>
                        <motion.p
                            initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true, margin: '-60px' }}
                            transition={{ duration: 0.55, delay: 0.07, ease: [0.23, 1, 0.32, 1] }}
                            className="section-sub"
                        >
                            Everything teams usually ask before connecting their data.
                        </motion.p>
                    </div>

                    {/* Accordion */}
                    <div>
                        {faqs.map((faq, index) => {
                            const isOpen = openIndex === index;
                            return (
                                <div key={index} className="border-b border-white/[0.07]">
                                    <button
                                        className="flex justify-between items-center w-full text-left py-6 group focus:outline-none focus-visible:ring-2 rounded-md"
                                        style={{ '--tw-ring-color': ACCENT }}
                                        onClick={() => setOpenIndex(isOpen ? null : index)}
                                        aria-expanded={isOpen}
                                    >
                                        <span
                                            className="font-display font-semibold text-[17px] tracking-tight transition-colors"
                                            style={{ color: isOpen ? ACCENT : '#FAFAFA' }}
                                        >
                                            {faq.question}
                                        </span>
                                        <motion.span
                                            animate={{ rotate: isOpen ? 45 : 0 }}
                                            transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
                                            className="w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ml-4 transition-colors"
                                            style={{
                                                borderColor: isOpen ? ACCENT : 'rgba(255,255,255,0.14)',
                                                color: isOpen ? ACCENT : '#78716C',
                                            }}
                                        >
                                            <Plus className="w-4 h-4" />
                                        </motion.span>
                                    </button>
                                    <AnimatePresence initial={false}>
                                        {isOpen && (
                                            <motion.div
                                                initial={{ height: 0, opacity: 0 }}
                                                animate={{ height: 'auto', opacity: 1 }}
                                                exit={{ height: 0, opacity: 0 }}
                                                transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
                                                className="overflow-hidden"
                                            >
                                                <p className="text-stone-400 pb-7 pr-10 leading-relaxed text-[15px]">{faq.answer}</p>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </section>
    );
};

export default FAQSection;
