import React from 'react';

// Real infrastructure the product runs on (verified in READMEs), not customers.
const stack = [
    'OpenRouter',
    'DuckDB',
    'MongoDB',
    'ChromaDB',
    'Polars',
    'FAISS',
];

const TrustedBy = () => {
    return (
        <section className="py-16 border-y border-white/[0.05] bg-white/[0.012] overflow-hidden">
            <div className="container mx-auto px-6">
                <div className="flex flex-col sm:flex-row items-center justify-center gap-x-8 gap-y-3 mb-10">
                    <p className="text-center text-stone-500 font-mono text-[10px] font-medium tracking-[0.22em] uppercase">
                        Powered by an open, modern stack
                    </p>
                    <span className="hidden sm:block w-px h-3.5 bg-white/10" aria-hidden="true" />
                    <p className="text-center text-stone-500 text-xs">
                        Free to start · No credit card · Works with the data you already have
                    </p>
                </div>

                <div className="relative flex overflow-x-hidden lp-marquee">
                    {/* Edge fades */}
                    <div className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#0A0A0A] to-transparent z-10 pointer-events-none" aria-hidden="true" />
                    <div className="absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-[#0A0A0A] to-transparent z-10 pointer-events-none" aria-hidden="true" />
                    <div className="lp-marquee-track opacity-45 hover:opacity-90 transition-opacity duration-500">
                        {[...stack, ...stack, ...stack, ...stack].map((name, index) => (
                            <span key={index} className="flex items-center gap-14">
                                <span className="font-display text-lg md:text-xl font-semibold text-stone-400 hover:text-white transition-colors cursor-default whitespace-nowrap tracking-tight">
                                    {name}
                                </span>
                                <span className="w-1 h-1 rounded-full bg-stone-700" aria-hidden="true" />
                            </span>
                        ))}
                    </div>
                </div>

                <p className="text-center text-stone-600 text-xs mt-10 max-w-xl mx-auto leading-relaxed">
                    DuckDB executes your queries. ChromaDB and FAISS store what your team has taught the
                    system. OpenRouter routes each question to the best model for the job.
                </p>
            </div>
        </section>
    );
};

export default TrustedBy;
