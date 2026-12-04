import React, { useState, useEffect, useCallback } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import Sidebar from './Sidebar';
import Header from './Header';
import ChatPanel from '../features/chat/ChatPanel';
import ProcessingModal from '../features/datasets/ProcessingModal';
import { cn } from '../../lib/utils';
import Logo from '../common/Logo';
import useDatasetStore from '../../store/datasetStore';
import useProjectStore from '../../store/projectStore';
import { agenticAPI } from '../../services/api';
import { toast } from 'react-hot-toast';

// Project pages already have an explicit "Ask AI Analyst" control, so the
// floating launcher would just duplicate the same action on one screen.
const SHOW_FAB_ROUTES = ['/app/dashboard', '/app/datasets'];
const DashboardLayout = () => {
  const location = useLocation();
  const [chatOpen, setChatOpen] = useState(false);
  const [chartContext, setChartContext] = useState(null);
  const [initialQuery, setInitialQuery] = useState(null);
  const { processingDatasetId, clearProcessingState } = useDatasetStore();

  const activeProjectId = location.pathname.match(/^\/app\/projects\/([^/]+)/)?.[1] || null;

  // Broadcast chatOpen changes so workspace headers (e.g. ProjectNotebookPage) stay in sync
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('chat-panel-state', { detail: { isOpen: chatOpen } }));
  }, [chatOpen]);

  useEffect(() => {
    const toggleHandler = (e) => {
      if (typeof e.detail?.open === 'boolean') {
        setChatOpen(e.detail.open);
      } else {
        setChatOpen((prev) => !prev);
      }
    };
    window.addEventListener('toggle-chat-panel', toggleHandler);
    return () => window.removeEventListener('toggle-chat-panel', toggleHandler);
  }, []);

  useEffect(() => {
    const handler = (e) => {
      setChartContext(e.detail || null);
      setChatOpen(true);
    };
    window.addEventListener('open-chat-with-context', handler);
    return () => window.removeEventListener('open-chat-with-context', handler);
  }, []);

  // Listen for investigate / query events from KPI cards & Insights
  useEffect(() => {
    // Use a stable reference for the handler to prevent duplicate listeners in StrictMode
    const handleQueryEvent = (e) => {
      const query = e.detail?.query || null;
      setInitialQuery(query);
      setChartContext(null); // clear any chart context
      setChatOpen(true);

      // --- IMPLICIT FEEDBACK / PASSIVE LEARNING ---
      // If the user clicks to investigate a chart point or insight, we treat it as an implicit "Useful" signal
      // so the AI learns their preferences passively without requiring explicit feedback clicks.
      if (query) {
        try {
          agenticAPI.submitFeedback({
            insight_text: `User implicitly investigated: "${query.substring(0, 100)}..."`,
            feedback_type: 'useful',
            dataset_id: null
          }).catch(() => console.debug('Implicit feedback saved successfully.'));
        } catch (error) {
          console.warn('Failed to log implicit belief:', error);
        }
      }
    };

    // Remove any existing listeners before adding new ones (prevents duplicates in StrictMode)
    window.removeEventListener('open-chat-with-query', handleQueryEvent);
    window.addEventListener('open-chat-with-query', handleQueryEvent, { once: false });
    
    return () => window.removeEventListener('open-chat-with-query', handleQueryEvent);
  }, []);

  const handleCloseChat = useCallback(() => {
    setChatOpen(false);
    setChartContext(null);
    setInitialQuery(null);
  }, []);

  const handleClearChartContext = useCallback(() => setChartContext(null), []);
  const handleClearInitialQuery = useCallback(() => {
    setInitialQuery(null);
  }, []);

  const handlePinToProject = useCallback(async (msg, cardType) => {
    if (!activeProjectId || !msg) return;
    const { addCell, activeDatasetId } = useProjectStore.getState();
    const firstLine = (msg.content || '')
      .split('\n')[0]
      .replace(/[*#>`]/g, '')
      .trim()
      .slice(0, 140);
    const kind = cardType === 'chart' ? 'chart' : cardType === 'table' ? 'table' : 'answer';
    const res = await addCell(activeProjectId, {
      kind,
      question: firstLine || `Pinned ${kind}`,
      answer_md: msg.content || firstLine || '',
      status: 'answered',
      provenance: {
        sql: msg.sql || null,
        row_count: msg.result_table?.total_rows ?? msg.result_table?.rows?.length ?? null,
        dataset_ids: activeDatasetId ? [String(activeDatasetId)] : [],
      },
    });
    if (res?.success) {
      toast.success('Saved to project findings');
    }
  }, [activeProjectId]);

  const showFab = SHOW_FAB_ROUTES.some((r) => location.pathname.startsWith(r));
  const showButton = showFab && !chatOpen;
  const isPlayground = location.pathname === '/app/playground';

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg-primary)]">
      {/* Sidebar — self-manages width */}
      {!isPlayground && <Sidebar />}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {!isPlayground && <Header />}

        <div className="flex-1 flex overflow-hidden relative">
          <main 
            className="flex-1 overflow-y-auto p-0 relative bg-[var(--bg-primary)]"
            style={{
              transition: 'margin-right 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
              marginRight: chatOpen ? 'var(--chat-panel-width, 480px)' : '0'
            }}
          >
            <Outlet />
          </main>

          {/* ═══ Slide-in Chat Panel ═══ */}
          <ChatPanel
            isOpen={chatOpen}
            onClose={handleCloseChat}
            chartContext={chartContext}
            onClearChartContext={handleClearChartContext}
            initialQuery={initialQuery}
            onClearInitialQuery={handleClearInitialQuery}
            onPinToCanvas={activeProjectId ? handlePinToProject : undefined}
          />
        </div>
      </div>

      {/* ═══ Floating AI Chat Button ═══ */}
      <AnimatePresence>
        {showButton && (
          <motion.button
            key="chat-fab"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            drag
            dragMomentum={false}
            dragConstraints={{ top: -window.innerHeight + 80, bottom: 0, left: -window.innerWidth + 80, right: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
            onClick={() => setChatOpen(true)}
            className={cn(
              "fixed bottom-6 right-6 z-50",
              "w-13 h-13 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing transition-shadow duration-300",
              "bg-surface dark:bg-black shadow-lg shadow-black/5 dark:shadow-black/60 hover:shadow-xl",
              "border border-black/5 dark:border-[var(--border-hover)]"
            )}
            title="Ask AI (Drag to move)"
          >
            <div className="w-10 h-10 flex items-center justify-center">
              <Logo size={32} />
            </div>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Processing Modal */}
      <ProcessingModal
        isOpen={!!processingDatasetId}
        datasetId={processingDatasetId}
        onClose={clearProcessingState}
      />
    </div>
  );
};

export default DashboardLayout;
