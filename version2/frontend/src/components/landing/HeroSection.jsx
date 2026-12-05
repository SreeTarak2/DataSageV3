import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
    ArrowRight,
    Database,
    Layout,
    Activity,
    Settings,
    BarChart3,
    TrendingUp,
    Users,
    CreditCard,
    Target,
    CheckCircle2
} from 'lucide-react';
import { Link } from 'react-router-dom';

const ACCENT = '#F97316';
const ACCENT_SOFT = 'rgba(249, 115, 22, 0.1)';
const ACCENT_BORDER = 'rgba(249, 115, 22, 0.28)';

const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
        opacity: 1,
        transition: { staggerChildren: 0.07, ease: 'easeOut', duration: 0.4 }
    }
};

const itemVariants = {
    hidden: { opacity: 0, y: 26 },
    visible: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.7, ease: [0.23, 1, 0.32, 1] }
    }
};

const HeroSection = () => {
    const prefersReducedMotion = useReducedMotion();

    return (
        <section className="relative min-h-[100dvh] flex items-center pt-36 pb-16 lg:pt-32 overflow-hidden">
            {/* Precision grid, very faint */}
            <div
                className="absolute inset-0 opacity-[0.035] pointer-events-none"
                style={{
                    backgroundImage:
                        'linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)',
                    backgroundSize: '64px 64px',
                    maskImage: 'radial-gradient(ellipse 90% 70% at 50% 0%, black 30%, transparent 75%)',
                    WebkitMaskImage: 'radial-gradient(ellipse 90% 70% at 50% 0%, black 30%, transparent 75%)'
                }}
                aria-hidden="true"
            />

            <div className="container mx-auto px-6 relative z-10">
                <div className="grid lg:grid-cols-[1.05fr_1fr] gap-14 lg:gap-10 items-center max-w-[1200px] mx-auto">
                    {/* Copy */}
                    <motion.div
                        className="flex flex-col items-start text-left"
                        variants={containerVariants}
                        initial="hidden"
                        animate="visible"
                    >
                        <motion.div variants={itemVariants} className="mb-8">
                            <Link
                                to="/demo"
                                className="inline-flex items-center gap-3 pl-4 pr-3 py-1.5 rounded-full bg-white/[0.03] border border-white/10 hover:border-[rgba(249,115,22,0.45)] transition-colors duration-300 group"
                            >
                                <span className="relative flex h-2 w-2">
                                    {!prefersReducedMotion && (
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60" style={{ background: ACCENT }} />
                                    )}
                                    <span className="relative inline-flex rounded-full h-2 w-2" style={{ background: ACCENT }} />
                                </span>
                                <span className="text-[12px] font-medium text-stone-300 group-hover:text-white transition-colors">
                                    Meet Signal: AI analytics that remembers your business
                                </span>
                                <ArrowRight className="w-3.5 h-3.5 text-stone-500 group-hover:text-white group-hover:translate-x-0.5 transition-[transform,color] duration-200" style={{ transitionTimingFunction: 'cubic-bezier(0.23,1,0.32,1)' }} />
                            </Link>
                        </motion.div>

                        <motion.h1
                            variants={itemVariants}
                            className="type-hero mb-7"
                        >
                            Turn raw data into <span style={{ color: ACCENT }}>answers that remember.</span>
                        </motion.h1>

                        <motion.p
                            variants={itemVariants}
                            className="text-lg md:text-xl text-stone-400 max-w-[52ch] mb-10 leading-[1.6] font-normal"
                        >
                            Connect your data, ask in plain English. Signal writes the SQL, charts the
                            answer, and learns your definitions.
                        </motion.p>

                        <motion.div variants={itemVariants} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 w-full sm:w-auto">
                            <Link to="/register" className="w-full sm:w-auto">
                                <span className="lp-btn lp-btn-primary w-full sm:w-auto">
                                    Start free
                                    <span className="btn-arrow-circle"><ArrowRight className="w-4 h-4" /></span>
                                </span>
                            </Link>
                            <Link to="/demo" className="w-full sm:w-auto">
                                <span className="lp-btn lp-btn-ghost w-full sm:w-auto">Book a demo</span>
                            </Link>
                        </motion.div>
                    </motion.div>

                    {/* Product preview in a double-bezel shell */}
                    <motion.div
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 40, rotateX: 8 }}
                        animate={{ opacity: 1, y: 0, rotateX: 0 }}
                        transition={{ duration: 1.1, delay: 0.35, ease: [0.23, 1, 0.32, 1] }}
                        className="relative perspective-[1600px]"
                    >
                        <div className="bezel shadow-[0_50px_120px_-30px_rgba(0,0,0,0.9),0_0_90px_-20px_rgba(249,115,22,0.12)]">
                            <div className="bezel-core">
                                <div className="flex flex-col h-[400px] sm:h-[440px] md:h-[520px]">
                                    {/* Window chrome */}
                                    <div className="h-12 bg-[#161619] flex items-center justify-between px-5 border-b border-white/[0.05]">
                                        <div className="flex items-center gap-3">
                                            <div className="flex gap-1.5">
                                                <div className="w-2.5 h-2.5 rounded-full bg-white/[0.08]" />
                                                <div className="w-2.5 h-2.5 rounded-full bg-white/[0.08]" />
                                                <div className="w-2.5 h-2.5 rounded-full bg-white/[0.08]" />
                                            </div>
                                            <div className="h-5 w-px bg-white/[0.07] mx-1" />
                                            <div className="flex items-center gap-2 text-[11px] font-medium text-stone-400">
                                                <Database className="w-3.5 h-3.5" />
                                                <span className="font-mono">datasets / production_metrics</span>
                                            </div>
                                        </div>
                                        <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-black/40 rounded-full border border-white/[0.06]">
                                            <span className="text-[10px] text-stone-500 font-mono">Ask anything...</span>
                                        </div>
                                    </div>

                                    <div className="flex-1 flex overflow-hidden">
                                        {/* Sidebar */}
                                        <div className="w-14 md:w-48 bg-[#131316] border-r border-white/[0.05] hidden md:flex flex-col py-5 px-3 gap-1 text-left">
                                            <p className="text-[9px] uppercase font-bold text-stone-600 tracking-[0.14em] mb-3 px-2">Main menu</p>
                                            <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg" style={{ background: ACCENT_SOFT, color: ACCENT }}>
                                                <Layout className="w-4 h-4" />
                                                <span className="text-xs font-semibold">Dashboard</span>
                                            </div>
                                            {[
                                                { label: 'Ask AI', icon: Activity },
                                                { label: 'Datasets', icon: BarChart3 },
                                                { label: 'Connectors', icon: Database },
                                                { label: 'Reports', icon: TrendingUp },
                                                { label: 'Settings', icon: Settings },
                                            ].map((item) => (
                                                <div key={item.label} className="flex items-center gap-2.5 px-3 py-2 text-stone-500 hover:text-stone-300 transition-colors cursor-pointer rounded-lg hover:bg-white/[0.04]">
                                                    <item.icon className="w-4 h-4" />
                                                    <span className="text-xs font-medium">{item.label}</span>
                                                </div>
                                            ))}

                                            <div className="mt-auto p-3.5 rounded-xl" style={{ background: ACCENT_SOFT, border: `1px solid ${ACCENT_BORDER}` }}>
                                                <p className="text-[10px] font-bold mb-1" style={{ color: ACCENT }}>Context memory active</p>
                                                <p className="text-[9px] text-stone-500 leading-snug">12 corrections learned. Answers stay true to your definitions.</p>
                                            </div>
                                        </div>

                                        {/* Main content */}
                                        <div className="flex-1 p-5 md:p-7 flex flex-col gap-5 bg-[#101013] overflow-y-auto custom-scrollbar">
                                            <div className="flex items-start justify-between gap-4">
                                                <div className="text-left">
                                                    <h3 className="font-display text-xl font-bold text-white tracking-tight">Executive overview</h3>
                                                    <p className="text-[10px] text-stone-500 uppercase tracking-[0.14em] font-semibold flex items-center gap-2 mt-1">
                                                        Updated 2 min ago <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                                    </p>
                                                </div>
                                                <button className="px-4 py-2 text-[11px] font-bold rounded-full text-white shrink-0 transition-colors" style={{ background: ACCENT }}>Ask AI</button>
                                            </div>

                                            {/* KPI cards */}
                                            <div className="grid grid-cols-2 gap-4">
                                                {[
                                                    { label: 'Total Revenue', value: '$12,450', trend: '+12.5%', icon: CreditCard },
                                                    { label: 'New Customers', value: '1,234', trend: '+18.2%', icon: Users },
                                                    { label: 'Active Projects', value: '45,678', trend: '-2.4%', icon: Target },
                                                    { label: 'Growth Rate', value: '4.5%', trend: '+0.8%', icon: TrendingUp },
                                                ].map((card, i) => (
                                                    <div key={i} className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.05] flex flex-col gap-2.5 text-left hover:bg-white/[0.04] transition-colors">
                                                        <div className="flex justify-between items-start">
                                                            <div className="p-1.5 bg-[#1a1a1e] rounded-lg border border-white/[0.06]" style={{ color: ACCENT }}>
                                                                <card.icon className="w-3.5 h-3.5" />
                                                            </div>
                                                            <span className={`text-[10px] font-bold font-mono ${card.trend.startsWith('+') ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                                {card.trend}
                                                            </span>
                                                        </div>
                                                        <div>
                                                            <p className="tnum text-xl font-bold text-white tracking-tight font-display">{card.value}</p>
                                                            <p className="text-[9px] text-stone-500 uppercase font-bold tracking-[0.12em]">{card.label}</p>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>

                                            {/* Chart + floating insight */}
                                            <div className="p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05] flex flex-col gap-6 flex-1 min-h-[220px] relative text-left">
                                                <div className="flex justify-between items-baseline">
                                                    <div>
                                                        <p className="text-[9px] text-stone-500 uppercase font-bold tracking-[0.14em] mb-1">Transaction history</p>
                                                        <p className="font-display text-2xl font-bold text-white tracking-tight">$142,500 <span className="text-xs font-semibold text-emerald-500 ml-1">+24%</span></p>
                                                    </div>
                                                    <div className="flex gap-1.5">
                                                        {['7D', '30D', '90D'].map((t) => (
                                                            <span key={t} className={`px-2.5 py-1 text-[9px] font-bold rounded-full border ${t === '30D' ? 'text-white border-transparent' : 'bg-white/[0.03] border-white/[0.06] text-stone-500'}`} style={t === '30D' ? { background: ACCENT } : undefined}>
                                                                {t}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>

                                                <div className="flex-1 flex items-end gap-2 px-1 pb-1">
                                                    {[30, 45, 60, 35, 75, 40, 85, 30, 95, 45, 65, 80, 50, 70, 40, 90, 60, 85, 40, 65, 50, 95, 30, 70].map((h, i) => (
                                                        <motion.div
                                                            key={i}
                                                            initial={prefersReducedMotion ? false : { height: 0 }}
                                                            animate={{ height: `${h}%` }}
                                                            transition={{ duration: 1, delay: 0.9 + i * 0.02, ease: 'easeOut' }}
                                                            className="flex-1 rounded-t-[3px]"
                                                            style={i === 19 ? { background: ACCENT, boxShadow: '0 0 18px rgba(249,115,22,0.45)' } : { background: 'rgba(255,255,255,0.09)' }}
                                                        />
                                                    ))}
                                                </div>

                                                <motion.div
                                                    initial={prefersReducedMotion ? false : { opacity: 0, x: 16 }}
                                                    animate={{ opacity: 1, x: 0 }}
                                                    transition={{ delay: 2.2, duration: 0.6, ease: [0.23, 1, 0.32, 1] }}
                                                    className="hidden sm:block absolute top-1/2 right-5 -translate-y-1/2 w-56 p-4 rounded-2xl z-20 text-left"
                                                    style={{ border: `1px solid ${ACCENT_BORDER}`, background: 'rgba(18,18,20,0.92)', backdropFilter: 'blur(8px)' }}
                                                >
                                                    <div className="flex items-center gap-2 mb-2">
                                                        <div className="w-1.5 h-1.5 rounded-full" style={{ background: ACCENT }} />
                                                        <p className="text-[9px] uppercase font-bold tracking-[0.14em]" style={{ color: ACCENT }}>AI observation</p>
                                                    </div>
                                                    <p className="text-[11px] text-stone-300 leading-relaxed">
                                                        Revenue spike in North America, correlated with the "Signal-v2" campaign.
                                                    </p>
                                                    <div className="mt-2.5 pt-2.5 border-t border-white/[0.07] flex items-center gap-1.5">
                                                        <CheckCircle2 className="w-3 h-3 shrink-0" style={{ color: ACCENT }} />
                                                        <span className="text-[9px] text-stone-500">Uses your definition of "Net Revenue"</span>
                                                    </div>
                                                </motion.div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Soft floor fade */}
                        <div className="absolute -bottom-16 inset-x-0 h-48 bg-gradient-to-t from-[#0A0A0A] via-[#0A0A0A]/50 to-transparent pointer-events-none" aria-hidden="true" />
                    </motion.div>
                </div>
            </div>
        </section>
    );
};

export default HeroSection;
