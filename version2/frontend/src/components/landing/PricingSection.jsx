import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { PricingTiers } from './PricingTiers';

const PricingSection = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="pricing" className="py-28 md:py-36 relative">
            <div className="container mx-auto px-6 max-w-[1200px] relative z-10">
                <div className="max-w-3xl mx-auto text-center mb-16 md:mb-20">
                    <motion.h2
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: '-60px' }}
                        transition={{ duration: 0.55, ease: [0.23, 1, 0.32, 1] }}
                        className="section-title mb-6"
                    >
                        Free to start. Honest from day one.
                    </motion.h2>
                    <motion.p
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: '-60px' }}
                        transition={{ duration: 0.55, delay: 0.07, ease: [0.23, 1, 0.32, 1] }}
                        className="section-sub mx-auto"
                    >
                        Start free today. Paid plans are in development. We'll tell you the price before we charge it.
                    </motion.p>
                </div>

                <PricingTiers />

                <p className="text-center text-sm text-stone-500 mt-14">
                    All plans include per-user daily budget caps. Predictable spend, no surprise bills.
                </p>
            </div>
        </section>
    );
};

export default PricingSection;
