import { motion } from 'framer-motion';

export const OutstationSelectionIndicator = () => (
  <motion.div
    layoutId="activeOutstationSubtype"
    className="absolute inset-0 bg-white rounded-lg shadow-sm border border-slate-200/20"
    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
  />
);
