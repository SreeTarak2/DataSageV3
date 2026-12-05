import React, { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { TrendingUp, Users, DollarSign } from 'lucide-react';

const ACCENT = '#F97316';

const tabs = [
    { id: 'sales', label: 'Sales metrics', icon: DollarSign },
    { id: 'users', label: 'User growth', icon: Users },
    { id: 'performance', label: 'Sys performance', icon: TrendingUp },
];

// Deterministic sample data (illustrative, not live)
const DATA = {
    sales: {
        kpis: [
            { label: 'Monthly Recurring Revenue', value: '$84,200', delta: '+6.8%' },
            { label: 'Net Revenue', value: '$112,450', delta: '+12.5%' },
            { label: 'Avg Order Value', value: '$248.10', delta: '+3.2%' },
        ],
        chart: [32, 45, 38, 52, 60, 55, 68, 74, 70, 82, 88, 96],
        label: 'Net revenue, last 12 months',
    },
    users: {
        kpis: [
            { label: 'Active Users', value: '48,210', delta: '+18.2%' },
            { label: 'New Signups', value: '3,405', delta: '+9.4%' },
            { label: 'Activation Rate', value: '61%', delta: '+2.1%' },
        ],
        chart: [12, 18, 22, 20, 28, 35, 33, 41, 47, 52, 58, 66],
        label: 'Active users, last 12 months',
    },
    performance: {
        kpis: [
            { label: 'Query Latency (p95)', value: '142ms', delta: '-18%' },
            { label: 'Uptime', value: '99.98%', delta: '+0.01%' },
            { label: 'Requests / day', value: '1.2M', delta: '+22%' },
        ],
        chart: [85, 78, 82, 70, 74, 66, 60, 58, 55, 50, 48, 44],
        label: 'Query latency (ms), trending down',
    },
};

const InteractiveDemo = () => {
    const [activeTab, setActiveTab] = useState(tabs[0].id);
    const data = DATA[activeTab];
    const prefersReducedMotion = useReducedMotion();

    return (
        <section id="demo" className="py-28 md:py-36 relative overflow-hidden">
            <div className="container mx-auto px-6 max-w-[1100px] relative z-10">
                <div className="text-center mb-14 md:mb-16">
                    <motion.h2
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: '-60px' }}
                        transition={{ duration: 0.55, ease: [0.23, 1, 0.32, 1] }}
                        className="section-title mb-5"
                    >
                        A preview of the product.
                    </motion.h2>
                    <motion.p
                        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 22 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: '-60px' }}
                        transition={{ duration: 0.55, delay: 0.07, ease: [0.23, 1, 0.32, 1] }}
                        className="section-sub mx-auto"
                    >
                        Sample dashboards styled like what Signal generates. Connect your own data to see it live.
                    </motion.p>
                </div>

                <motion.div
                    initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 36 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: '-60px' }}
                    transition={{ duration: 0.7, delay: 0.1, ease: [0.23, 1, 0.32, 1] }}
                    className="bezel shadow-[0_50px_120px_-40px_rgba(0,0,0,0.9)]"
                >
                    <div className="bezel-core flex flex-col md:flex-row min-h-[540px]">
                        {/* Tabs */}
                        <div
                            role="tablist"
                            aria-label="Sample dashboards"
                            className="w-full md:w-60 shrink-0 bg-white/[0.015] border-b md:border-b-0 md:border-r border-white/[0.06] p-4 flex md:flex-col gap-2 overflow-x-auto"
                        >
                            {tabs.map((tab) => {
                                const Icon = tab.icon;
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        role="tab"
                                        aria-selected={isActive}
                                        aria-controls={`panel-${tab.id}`}
                                        id={`tab-${tab.id}`}
                                        onClick={() => setActiveTab(tab.id)}
                                        className={`flex items-center gap-3 px-4 py-3.5 rounded-full text-sm font-medium transition-[background-color,color,box-shadow] duration-200 whitespace-nowrap focus:outline-none focus-visible:ring-2 ${
                                            isActive ? 'text-white' : 'text-stone-500 hover:bg-white/[0.04] hover:text-stone-200'
                                        }`}
                                        style={{
                                            ...(isActive ? { background: ACCENT, boxShadow: '0 8px 24px -8px rgba(249,115,22,0.5), inset 0 1px 0 rgba(255,255,255,0.25)' } : undefined),
                                            '--tw-ring-color': ACCENT,
                                        }}
                                    >
                                        <Icon className="w-4 h-4" />
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Content */}
                        <div className="flex-1 p-6 md:p-8 relative">
                            <AnimatePresence mode="wait">
                                <motion.div
                                    key={activeTab}
                                    role="tabpanel"
                                    id={`panel-${activeTab}`}
                                    aria-labelledby={`tab-${activeTab}`}
                                    initial={{ opacity: 0, x: prefersReducedMotion ? 0 : 12 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{
                                        opacity: 0,
                                        x: prefersReducedMotion ? 0 : -12,
                                        transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] },
                                    }}
                                    transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
                                    className="h-full flex flex-col gap-6"
                                >
                                    {/* KPI row */}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        {data.kpis.map((kpi) => (
                                            <div key={kpi.label} className="bg-white/[0.025] border border-white/[0.05] rounded-2xl p-5">
                                                <div className="text-stone-500 text-[10px] font-mono tracking-[0.14em] uppercase mb-2.5">{kpi.label}</div>
                                                <div className="font-display text-3xl font-bold text-white mb-2 tracking-tight">{kpi.value}</div>
                                                <div className="text-xs font-semibold flex items-center gap-1 font-mono" style={{ color: ACCENT }}>
                                                    <TrendingUp className="w-3 h-3" /> {kpi.delta} this period
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Chart */}
                                    <div className="flex-1 bg-white/[0.015] border border-white/[0.05] rounded-3xl p-6 md:p-8 flex flex-col justify-end relative overflow-hidden min-h-[260px]">
                                        <div className="absolute top-6 left-7 text-stone-300 text-sm font-medium">{data.label}</div>
                                        <div className="flex items-end justify-between h-44 gap-2.5 w-full mt-10">
                                            {data.chart.map((h, i) => (
                                                <motion.div
                                                    key={i}
                                                    initial={prefersReducedMotion ? false : { height: 0 }}
                                                    animate={{ height: `${h}%` }}
                                                    transition={{ duration: 0.5, delay: i * 0.04, ease: 'easeOut' }}
                                                    className="w-full rounded-t-md"
                                                    style={{ background: i === data.chart.length - 1 ? ACCENT : 'rgba(249,115,22,0.45)' }}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                </motion.div>
                            </AnimatePresence>
                        </div>
                    </div>
                </motion.div>
            </div>
        </section>
    );
};

export default InteractiveDemo;
