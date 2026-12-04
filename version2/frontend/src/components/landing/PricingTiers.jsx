import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { TIERS } from './pricingTiers';

const ACCENT = '#F97316';

const TierCard = ({ tier, index }) => {
  const { featured } = tier;
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.55, delay: prefersReducedMotion ? 0 : index * 0.09, ease: [0.16, 1, 0.3, 1] }}
      className={`relative rounded-[1.75rem] p-8 md:p-9 flex flex-col text-left ${
        featured ? 'md:-translate-y-3' : ''
      }`}
      style={
        featured
          ? {
              background: '#141416',
              border: `1px solid ${ACCENT}`,
              boxShadow: '0 0 70px -18px rgba(249,115,22,0.45)',
            }
          : { background: '#121214', border: '1px solid rgba(255,255,255,0.07)' }
      }
    >
      {featured && (
        <div
          className="absolute -top-3.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 text-[10px] font-bold px-3.5 py-1.5 rounded-full uppercase tracking-[0.14em] text-white whitespace-nowrap"
          style={{ background: ACCENT }}
        >
          Coming soon
        </div>
      )}
      <h3 className="font-display text-xl font-bold mb-1.5 text-white tracking-tight">{tier.name}</h3>
      <p className="text-stone-500 text-sm mb-7 leading-relaxed">{tier.blurb}</p>
      <div className="mb-7">
        <span className="font-display text-[40px] leading-none font-bold text-white tracking-tight">{tier.price}</span>
        {tier.priceNote && <span className="text-sm font-normal text-stone-500 ml-1.5">{tier.priceNote}</span>}
      </div>
      <Link to={tier.ctaTo} className="mb-8 block">
        {featured ? (
          <span className="lp-btn lp-btn-primary w-full">
            {tier.cta}
            <span className="btn-arrow-circle"><ArrowRight className="w-4 h-4" /></span>
          </span>
        ) : (
          <span className="lp-btn lp-btn-ghost w-full" style={{ padding: '13px 26px' }}>{tier.cta}</span>
        )}
      </Link>
      <ul className="space-y-3.5 text-sm text-stone-300 mt-auto border-t border-white/[0.06] pt-7">
        {tier.features.map((f) => (
          <li key={f} className="flex items-start gap-3">
            <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: ACCENT }} />
            <span className="leading-relaxed">{f}</span>
          </li>
        ))}
      </ul>
    </motion.div>
  );
};

export const PricingTiers = () => (
  <div className="grid md:grid-cols-3 gap-5 max-w-5xl mx-auto items-stretch">
    {TIERS.map((tier, i) => (
      <TierCard key={tier.name} tier={tier} index={i} />
    ))}
  </div>
);

export default PricingTiers;
