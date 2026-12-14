import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Megaphone, Clock } from 'lucide-react';
import { RegistrationFormPopup } from '../types';

interface RegistrationPopupModalProps {
    popup: RegistrationFormPopup | null;
    theme?: string;
    sectionLabel?: string;
    onClose: () => void;
}

export const RegistrationPopupModal: React.FC<RegistrationPopupModalProps> = ({
    popup,
    theme,
    sectionLabel,
    onClose,
}) => {
    const [secondsLeft, setSecondsLeft] = useState<number>(0);

    useEffect(() => {
        if (!popup) return;
        const timerVal = Number(popup.autoCloseTimer) || 0;
        setSecondsLeft(timerVal);
    }, [popup]);

    useEffect(() => {
        if (!popup) return;
        const timerVal = Number(popup.autoCloseTimer) || 0;
        if (timerVal <= 0) return;

        if (secondsLeft <= 0) {
            onClose();
            return;
        }

        const t = setTimeout(() => {
            setSecondsLeft((prev) => Math.max(0, prev - 1));
        }, 1000);

        return () => clearTimeout(t);
    }, [popup, secondsLeft, onClose]);

    useEffect(() => {
        if (!popup) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [popup, onClose]);

    const normalizedTheme = (theme || 'DEFAULT').toUpperCase();
    const isClassicNeon = normalizedTheme === 'CLASSIC_NEON';
    const isNavyGolden = normalizedTheme === 'NAVY_GOLDEN';
    const isAdvaya = normalizedTheme === 'ADVAYA';
    const isDarkTheme = isClassicNeon || isNavyGolden || isAdvaya;

    const cardSurfaceClass = isClassicNeon
        ? 'bg-[#0D1311] border-[#A6FF00]/35 text-white'
        : isNavyGolden
        ? 'bg-[#031411] border-[#A6FF00]/30 text-white'
        : isAdvaya
        ? 'bg-[#14110C] border-amber-500/35 text-amber-50'
        : 'bg-white border-gray-200 text-gray-900';

    const accentTextClass = isClassicNeon || isNavyGolden
        ? 'text-[#A6FF00]'
        : isAdvaya
        ? 'text-amber-400'
        : 'text-blue-600';

    const buttonClass = isClassicNeon || isNavyGolden
        ? 'bg-[#A6FF00] hover:bg-[#b8ff33] text-black'
        : isAdvaya
        ? 'bg-amber-500 hover:bg-amber-400 text-black'
        : 'bg-blue-600 hover:bg-blue-700 text-white';

    const secondaryTextClass = isDarkTheme ? 'text-slate-300' : 'text-gray-600';
    const mutedTextClass = isDarkTheme ? 'text-slate-400' : 'text-gray-500';
    const dividerClass = isDarkTheme ? 'border-white/10' : 'border-gray-100';

    return (
        <AnimatePresence>
            {popup && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-[260] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
                    onClick={onClose}
                    role="dialog"
                    aria-modal="true"
                    aria-label={popup.title || 'Registration Notice'}
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 8 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        onClick={(e) => e.stopPropagation()}
                        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${cardSurfaceClass}`}
                    >
                        <div className={`px-6 py-4 border-b flex items-center justify-between gap-4 ${dividerClass}`}>
                            <div className="min-w-0 flex items-center gap-3">
                                <div className={`p-2 rounded-xl shrink-0 ${isDarkTheme ? 'bg-white/5' : 'bg-blue-50'} ${accentTextClass}`}>
                                    <Megaphone className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                    <h3 className="text-base font-bold tracking-tight truncate">
                                        {popup.title?.trim() || 'Tournament Notice'}
                                    </h3>
                                    {(sectionLabel || (Number(popup.autoCloseTimer) || 0) > 0) && (
                                        <div className={`flex items-center gap-2 text-xs ${mutedTextClass}`}>
                                            {sectionLabel && <span>{sectionLabel}</span>}
                                            {sectionLabel && (Number(popup.autoCloseTimer) || 0) > 0 && (
                                                <span aria-hidden="true">·</span>
                                            )}
                                            {(Number(popup.autoCloseTimer) || 0) > 0 && (
                                                <span className="inline-flex items-center gap-1 tabular-nums">
                                                    <Clock className="w-3 h-3" />
                                                    Closing in {secondsLeft}s
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close popup"
                                className={`p-2 rounded-xl transition-colors shrink-0 ${isDarkTheme ? 'text-white/60 hover:text-white hover:bg-white/10' : 'text-gray-400 hover:text-gray-700 hover:bg-gray-100'}`}
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
                            {popup.imageUrl && (
                                <div className={`rounded-2xl overflow-hidden border ${dividerClass} bg-black/20 shadow-xl`}>
                                    <img
                                        src={popup.imageUrl}
                                        alt={popup.title || 'Registration notice'}
                                        referrerPolicy="no-referrer"
                                        loading="eager"
                                        decoding="async"
                                        style={{ imageRendering: '-webkit-optimize-contrast' }}
                                        className="w-full h-auto max-h-[65vh] object-contain mx-auto block"
                                    />
                                </div>
                            )}

                            {popup.message?.trim() && (
                                <p className={`text-sm leading-relaxed whitespace-pre-wrap ${secondaryTextClass}`}>
                                    {popup.message}
                                </p>
                            )}
                        </div>

                        <div className={`px-6 py-4 border-t flex items-center justify-end gap-3 ${dividerClass}`}>
                            <button
                                type="button"
                                onClick={onClose}
                                className={`px-6 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 whitespace-nowrap shrink-0 ${buttonClass}`}
                            >
                                {popup.buttonText?.trim() || 'Continue'}
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
