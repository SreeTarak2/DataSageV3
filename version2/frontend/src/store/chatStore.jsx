import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { aiAPI, chatAPI } from '../services/api';
import { broadcast, onCrossTabMessage } from '../lib/crossTabSync';
/**
 * Extract text content from potentially JSON-formatted LLM responses.
 * Handles: { "response": "..." }, partial JSON, malformed streaming responses.
 */
const extractTextFromResponse = (content) => {
  if (!content || typeof content !== 'string') return content || '';

  let trimmed = content.trim();

  // Strip markdown code fences — some models wrap JSON in ```json ... ```
  if (trimmed.startsWith('```')) {
    trimmed = trimmed.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```\s*$/, '').trim();
  }

  // Check for partial JSON fragments first (e.g., 'ng": "Hello...')
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    // Look for pattern like: key": "value or just extract after ": "
    const partialMatch = trimmed.match(/^[a-z_]*"?\s*:\s*"(.+)/is);
    if (partialMatch) {
      let extracted = partialMatch[1].replace(/"\s*[,}]?\s*$/, '');
      if (extracted.length > 10) return extracted;
    }
    return content;
  }

  // Try to parse as valid JSON
  try {
    const parsed = JSON.parse(trimmed);

    // Extract from known fields
    if (parsed.response) return parsed.response;
    if (parsed.response_text) return parsed.response_text;
    if (parsed.greeting) return parsed.greeting;
    if (parsed.text) return parsed.text;
    if (parsed.content) return parsed.content;
    if (parsed.answer) return parsed.answer;
    if (parsed.message) return parsed.message;
    if (parsed.reasoning) return parsed.reasoning;
    if (parsed.output) return parsed.output;

    // If the payload is structured but only contains chart config, do not dump raw JSON into chat.
    if (parsed.chart_config && typeof parsed.chart_config === 'object') {
      return "I've prepared a supporting chart, but the summary text was missing from the model response.";
    }

    // Handle tasks array
    if (parsed.tasks && Array.isArray(parsed.tasks)) {
      return parsed.tasks.map((t, i) =>
        `${i + 1}. **${t.task || t.name}**: ${t.description || ''}`
      ).join('\n');
    }

    // Find any long string value
    const stringVals = Object.values(parsed).filter(v => typeof v === 'string' && v.length > 20);
    if (stringVals.length > 0) return stringVals.join('\n\n');

    return JSON.stringify(parsed, null, 2);
  } catch {
    // Regex fallback for malformed JSON
    const match = trimmed.match(/"(?:response|text|content|answer|message)"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
    if (match && match[1]) {
      return match[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
    }
    return content;
  }
};

const isBackendConversationId = (value) =>
  typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);

const useChatStore = create(
  persist(
    (set, get) => ({
      conversations: {},
      currentConversationId: null,
      loading: false,
      error: null,
      
      // Streaming state
      streamingMessageId: null,   // ID of message currently being streamed
      streamingContent: '',       // Accumulated streamed content
      isStreaming: false,         // Whether currently receiving stream

      // Version tracking: { parentMessageId: [msg1, msg2, ...] }
      versionMap: {},
      // Current version index per parent: { parentMessageId: 0 }
      versionIndex: {},

      // Actions
      setLoading: (loading) => set({ loading }),
      setError: (error) => set({ error }),
      clearError: () => set({ error: null }),

      // Streaming actions
      startStreaming: (messageId) => set({
        streamingMessageId: messageId,
        streamingContent: '',
        isStreaming: true,
        loading: true
      }),

      appendStreamingToken: (token) => set(state => ({
        streamingContent: state.streamingContent + token
      })),

      finishStreaming: (fullContent, chartConfig = null, sql = null, insights = [], dataSummary = '', resultTable = null, followUpSuggestions = [], showFollowUpSuggestions = false, renderIntent = null, thinkingSteps = [], showWork = null) => {
        const state = get();
        const { currentConversationId, streamingMessageId } = state;

        if (!currentConversationId) {
          set({ isStreaming: false, streamingMessageId: null, streamingContent: '', loading: false });
          return;
        }

        // Create the final AI message - extract text if response is JSON
        const aiMessage = {
          id: streamingMessageId || `msg_${Date.now()}_ai`,
          role: 'assistant',
          content: extractTextFromResponse(fullContent),
          chart_config: chartConfig,
          sql: sql ?? null,
          result_table: resultTable,
          follow_up_suggestions: followUpSuggestions,
          show_follow_up_suggestions: showFollowUpSuggestions,
          insights: insights,
          data_summary: dataSummary,
          // Agentic render intent: controls which blocks are shown in the UI
          render_intent: renderIntent || null,
          thinking_steps: thinkingSteps,
          show_work: showWork,
          timestamp: new Date().toISOString(),
        };

        // Add to conversation
        set(state => ({
          conversations: {
            ...state.conversations,
            [currentConversationId]: {
              ...state.conversations[currentConversationId],
              messages: [
                ...(state.conversations[currentConversationId]?.messages || []),
                aiMessage
              ]
            }
          },
          isStreaming: false,
          streamingMessageId: null,
          streamingContent: '',
          loading: false
        }));
      },

      cancelStreaming: () => {
        const state = get();
        const { currentConversationId, streamingMessageId, streamingContent } = state;
        // Save whatever was streamed so far as a partial message — don't discard the user's wait
        if (currentConversationId && streamingContent && streamingContent.trim().length > 0) {
          const partialMessage = {
            id: streamingMessageId || `msg_${Date.now()}_ai`,
            role: 'assistant',
            content: extractTextFromResponse(streamingContent),
            isCancelled: true,
            timestamp: new Date().toISOString(),
          };
          set(state => ({
            conversations: {
              ...state.conversations,
              [currentConversationId]: {
                ...state.conversations[currentConversationId],
                messages: [
                  ...(state.conversations[currentConversationId]?.messages || []),
                  partialMessage,
                ],
              },
            },
            isStreaming: false,
            streamingMessageId: null,
            streamingContent: '',
            loading: false,
          }));
        } else {
          set({ isStreaming: false, streamingMessageId: null, streamingContent: '', loading: false });
        }
      },

      // ── Version Management Actions ──

      addVersion: (parentMessageId, versionMessage) => {
        set(state => {
          const existing = state.versionMap[parentMessageId] || [];
          const newIndex = existing.length;
          return {
            versionMap: {
              ...state.versionMap,
              [parentMessageId]: [...existing, versionMessage]
            },
            versionIndex: {
              ...state.versionIndex,
              [parentMessageId]: newIndex
            }
          };
        });
      },

      setVersionIndex: (parentMessageId, index) => {
        set(state => ({
          versionIndex: {
            ...state.versionIndex,
            [parentMessageId]: index
          }
        }));
      },

      getVersionsForParent: (parentMessageId) => {
        return get().versionMap[parentMessageId] || [];
      },

      getCurrentVersion: (parentMessageId) => {
        const versions = get().versionMap[parentMessageId] || [];
        const index = get().versionIndex[parentMessageId] || 0;
        return versions[index] || null;
      },

      // Message editing action
      editMessage: (messageId, newContent, conversationId) => {
        const state = get();
        const convId = conversationId || state.currentConversationId;

        if (!convId || !state.conversations[convId]) {
          console.error('Cannot edit message: conversation not found');
          return null;
        }

        const conversation = state.conversations[convId];
        const messageIndex = conversation.messages.findIndex(m => m.id === messageId);

        if (messageIndex === -1) {
          console.error('Cannot edit message: message not found');
          return null;
        }

        const originalMessage = conversation.messages[messageIndex];

        // Only allow editing user messages
        if (originalMessage.role !== 'user') {
          console.error('Cannot edit non-user messages');
          return null;
        }

        // Create edited message with history tracking
        const editedMessage = {
          ...originalMessage,
          content: newContent,
          isEdited: true,
          editHistory: [
            ...(originalMessage.editHistory || []),
            {
              content: originalMessage.content,
              editedAt: new Date().toISOString()
            }
          ],
          originalContent: originalMessage.originalContent || originalMessage.content
        };

        // Truncate all messages after the edited one (they become invalid)
        const truncatedMessages = conversation.messages.slice(0, messageIndex);
        truncatedMessages.push(editedMessage);

        // Update the conversation
        set(state => ({
          conversations: {
            ...state.conversations,
            [convId]: {
              ...state.conversations[convId],
              messages: truncatedMessages,
              updatedAt: new Date().toISOString()
            }
          }
        }));

        // Return the new content so caller can re-send
        return {
          success: true,
          newContent,
          conversationId: convId,
          truncatedCount: conversation.messages.length - messageIndex - 1
        };
      },

      // Rerun a user message (removes AI response and allows re-execution)
      rerunMessage: (messageId, conversationId) => {
        const state = get();
        const convId = conversationId || state.currentConversationId;

        if (!convId || !state.conversations[convId]) {
          console.error('Cannot rerun message: conversation not found');
          return null;
        }

        const conversation = state.conversations[convId];
        const messageIndex = conversation.messages.findIndex(m => m.id === messageId);

        if (messageIndex === -1) {
          console.error('Cannot rerun message: message not found');
          return null;
        }

        const message = conversation.messages[messageIndex];

        // Only allow rerunning user messages
        if (message.role !== 'user') {
          console.error('Cannot rerun non-user messages');
          return null;
        }

        // Truncate all messages after this user message (remove AI response)
        const truncatedMessages = conversation.messages.slice(0, messageIndex + 1);

        // Update the conversation
        set(state => ({
          conversations: {
            ...state.conversations,
            [convId]: {
              ...state.conversations[convId],
              messages: truncatedMessages,
              updatedAt: new Date().toISOString()
            }
          }
        }));

        // Return the message content so caller can re-send
        return {
          success: true,
          content: message.content,
          conversationId: convId,
          truncatedCount: conversation.messages.length - messageIndex - 1
        };
      },

      // Load conversations from database
      loadConversations: async () => {
        try {
          set({ loading: true, error: null });
          const response = await chatAPI.getConversations();
          const dbConversations = Array.isArray(response.data)
            ? response.data
            : response.data?.conversations || [];

          // Convert database format to store format
          const conversations = {};
          dbConversations.forEach(conv => {
            // Map backend message format to frontend format
            const messages = (conv.messages || []).map((msg, idx) => ({
              id: msg.id || `msg_${conv._id}_${idx}`,
              role: msg.role === 'ai' ? 'assistant' : msg.role, // Map "ai" to "assistant"
              content: msg.role !== 'user' ? extractTextFromResponse(msg.content) : msg.content,
              chart_config: msg.chart_config || null,
              result_table: msg.result_table || null,
              follow_up_suggestions: msg.follow_up_suggestions || [],
              show_follow_up_suggestions: msg.show_follow_up_suggestions || false,
              sql: msg.sql || null,
              technical_details: msg.technical_details || null,
              // Restore render_intent so historical messages render correctly
              render_intent: msg.render_intent || null,
              timestamp: msg.timestamp || conv.created_at
            }));

            conversations[conv._id] = {
              id: conv._id,
              datasetId: conv.dataset_id,
              datasetName: conv.dataset_name,
              title: conv.title || null,
              // Slim list: bodies load on open (hydrateConversationCharts)
              messages: messages,
              messageCount: conv.message_count ?? messages.length,
              firstUserMessage: conv.first_user_message || null,
              lastMessage: conv.last_message || null,
              createdAt: conv.created_at,
              updatedAt: conv.updated_at || conv.created_at
            };
          });

          // Merge over existing state: never wipe message bodies/charts of a
          // conversation the user has open (slim list has no bodies).
          set((state) => {
            const merged = { ...state.conversations };
            for (const [id, conv] of Object.entries(conversations)) {
              const existing = state.conversations[id];
              merged[id] = {
                ...conv,
                messages: existing?.messages?.length ? existing.messages : conv.messages,
                ...(existing?.messages?.length
                  ? {
                      firstUserMessage: existing.firstUserMessage ?? conv.firstUserMessage,
                      lastMessage: existing.lastMessage ?? conv.lastMessage,
                    }
                  : {}),
              };
            }
            return { conversations: merged, loading: false };
          });
          return conversations;
        } catch (error) {
          console.error('Failed to load conversations:', error);
          set({ error: 'Failed to load chat history', loading: false });
          return {};
        }
      },

      // Start new conversation
      startNewConversation: (datasetId) => {
        const conversationId = `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        set((state) => ({
          conversations: {
            ...state.conversations,
            [conversationId]: {
              id: conversationId,
              datasetId,
              messages: [],
              createdAt: new Date().toISOString(),
            }
          },
          currentConversationId: conversationId
        }));
        return conversationId;
      },

      // Send message
      // options.skipUserMessage = true when the caller already added the user message to the
      // conversation (e.g. ChatPage pre-appends it for instant UI feedback before calling here).
      sendMessage: async (message, datasetId, conversationId = null, options = {}) => {
        const {
          skipUserMessage = false,
          mode = null,
          provider = null,
          model = null,
          reasoningEffort = null,
        } = options;
        set({ loading: true, error: null });

        // Get or create conversation (use temporary ID if new)
        let currentConvId = conversationId || get().currentConversationId;
        const isNewConversation = !currentConvId;
        if (!currentConvId) {
          currentConvId = get().startNewConversation(datasetId);
        }

        if (!skipUserMessage) {
          // Add user message immediately
          const userMessage = {
            id: `msg_${Date.now()}_user`,
            role: 'user',
            content: message,
            timestamp: new Date().toISOString(),
          };

          // Add user message to conversation immediately
          set((state) => ({
            conversations: {
              ...state.conversations,
              [currentConvId]: {
                ...state.conversations[currentConvId],
                messages: [
                  ...(state.conversations[currentConvId]?.messages || []),
                  userMessage
                ]
              }
            }
          }));
        }

        try {
          const persistedConversationId = isBackendConversationId(currentConvId)
            ? currentConvId
            : (isBackendConversationId(conversationId) ? conversationId : null);

          const response = await aiAPI.processChat(datasetId, message, persistedConversationId, {
            mode,
            provider,
            model,
            reasoningEffort,
          });

          // Backend returns: { response, chart_config, conversation_id }
          const backendConvId = response.data.conversation_id;
          const aiResponse = response.data.response;
          const chart_config = response.data.chart_config;
          const sql = response.data.sql || null;
          const result_table = response.data.result_table || response.data.resultTable || null;
          const follow_up_suggestions = response.data.follow_up_suggestions || response.data.followUpSuggestions || [];
          const show_follow_up_suggestions = response.data.show_follow_up_suggestions || response.data.showFollowUpSuggestions || false;

          // If backend returned a different conversation ID (first message), migrate the conversation
          let finalConvId = currentConvId;
          if (isNewConversation && backendConvId && backendConvId !== currentConvId) {
            finalConvId = backendConvId;
            // Move conversation to backend ID
            set((state) => {
              const tempConv = state.conversations[currentConvId];
              const newConversations = { ...state.conversations };
              delete newConversations[currentConvId];
              newConversations[finalConvId] = {
                ...tempConv,
                id: finalConvId
              };
              return {
                conversations: newConversations,
                currentConversationId: finalConvId
              };
            });
          }

          const aiMessage = {
            id: `msg_${Date.now()}_ai`,
            role: 'assistant',
            content: extractTextFromResponse(aiResponse) || 'No response from AI',
            chart_config: chart_config || null,
            sql,
            result_table,
            follow_up_suggestions,
            show_follow_up_suggestions,
            timestamp: new Date().toISOString(),
          };

          set((state) => ({
            conversations: {
              ...state.conversations,
              [finalConvId]: {
                ...state.conversations[finalConvId],
                messages: [
                  ...(state.conversations[finalConvId]?.messages || []),
                  aiMessage
                ]
              }
            },
            currentConversationId: finalConvId,
            loading: false,
            isStreaming: false,
            streamingMessageId: null,
            streamingContent: ''
          }));

          return { success: true, conversationId: finalConvId };
        } catch (error) {
          console.error('Send message error:', error);
          
          // Extract error details
          const rawDetail = error.response?.data?.detail ?? error.message ?? 'Failed to send message';
          const errorDetail = Array.isArray(rawDetail)
            ? rawDetail.map(e => (typeof e === 'object' ? JSON.stringify(e) : String(e))).join('; ')
            : typeof rawDetail === 'object' && rawDetail !== null
              ? JSON.stringify(rawDetail)
              : String(rawDetail);
          const errorStatus = error.response?.status;
          
          // Check if this is a fallback response (backend returns fallback on rate limit)
          const responseData = error.response?.data;
          if (responseData?.is_fallback) {
            // Backend returned a fallback response - treat it as success
            const aiMessage = {
              id: `msg_${Date.now()}_ai`,
              role: 'assistant',
              content: responseData.response || responseData.response_text || '',
              chart_config: null,
              sql: null,
              timestamp: new Date().toISOString(),
              is_fallback: true,
              fallback_reason: responseData.fallback_reason
            };

            set((state) => ({
              conversations: {
                ...state.conversations,
                [currentConvId]: {
                  ...state.conversations[currentConvId],
                  messages: [
                    ...(state.conversations[currentConvId]?.messages || []),
                    aiMessage
                  ]
                }
              },
              loading: false,
              error: null
            }));

            return { success: true, conversationId: currentConvId, is_fallback: true };
          }
          
          // Format user-friendly error message
          let userFriendlyError = errorDetail;
          
          if (errorStatus === 429 || errorDetail.toLowerCase().includes('rate') || errorDetail.toLowerCase().includes('limit')) {
            userFriendlyError = "The AI is experiencing high demand. Your question will be processed when capacity is available. Try checking the Dashboard for pre-computed insights.";
          } else if (errorStatus === 502 || errorStatus === 503 || errorDetail.toLowerCase().includes('unavailable')) {
            userFriendlyError = "The AI service is temporarily unavailable. Please try again in a few minutes.";
          } else if (errorDetail.toLowerCase().includes('timeout')) {
            userFriendlyError = "The request took too long. Try asking a simpler question.";
          } else if (errorStatus === 404) {
            userFriendlyError = "Dataset not found. Please select a valid dataset.";
          } else if (errorStatus === 409) {
            userFriendlyError = "Dataset is still processing. Please wait a moment and try again.";
          }
          
          set({
            error: userFriendlyError,
            loading: false,
            isStreaming: false,
            streamingMessageId: null,
            streamingContent: ''
          });
          
          return { 
            success: false, 
            error: userFriendlyError,
            errorType: errorStatus === 429 ? 'rate_limit' : 
                      (errorStatus === 502 || errorStatus === 503) ? 'unavailable' :
                      errorDetail.toLowerCase().includes('timeout') ? 'timeout' : 'generic'
          };
        }
      },

      // Get conversation messages
      getConversationMessages: (conversationId) => {
        const conversation = get().conversations[conversationId];
        return conversation ? conversation.messages : [];
      },

      // Get current conversation messages
      getCurrentConversationMessages: () => {
        const { currentConversationId, conversations } = get();
        return currentConversationId ? conversations[currentConversationId]?.messages || [] : [];
      },

      // Set current conversation
      setCurrentConversation: (conversationId) => {
        set({ currentConversationId: conversationId });
      },

      // Clear conversation (delete from both store and database)
      clearConversation: async (conversationId) => {
        try {
          // Delete from database
          await chatAPI.deleteConversation(conversationId);

          // Remove from store
          set((state) => {
            const newConversations = { ...state.conversations };
            delete newConversations[conversationId];
            return {
              conversations: newConversations,
              currentConversationId: state.currentConversationId === conversationId ? null : state.currentConversationId
            };
          });
        } catch (error) {
          console.error('Failed to delete conversation:', error);
          // Still remove from store even if database deletion fails
          set((state) => {
            const newConversations = { ...state.conversations };
            delete newConversations[conversationId];
            return {
              conversations: newConversations,
              currentConversationId: state.currentConversationId === conversationId ? null : state.currentConversationId
            };
          });
        }
      },

      // Start a new chat (clear current conversation)
      startNewChat: () => {
        set({ currentConversationId: null });
      },

      // Clear all conversations
      clearAllConversations: () => {
        set({ conversations: {}, currentConversationId: null });
      },

      // Reset full chat store state (used on auth/user switch)
      resetState: () => {
        set({
          conversations: {},
          currentConversationId: null,
          loading: false,
          error: null,
          streamingMessageId: null,
          streamingContent: '',
          isStreaming: false,
        });
      },

      // Get conversation by ID
      getConversation: (conversationId) => {
        return get().conversations[conversationId] || null;
      },

      // Re-fetch one conversation from the backend and merge heavy fields
      // (chart_config, result_table, show_work) back into the stored messages.
      // localStorage persistence strips these (50-200KB per message), so after
      // a page refresh charts would vanish without this hydration pass.
      hydrateConversationCharts: async (conversationId) => {
        if (!conversationId) return;
        try {
          const response = await chatAPI.getConversation(conversationId);
          const conv = response.data?.conversation || response.data;
          if (!conv || !Array.isArray(conv.messages)) return;
          set((state) => {
            const existing = state.conversations[conversationId];
            const byId = {};
            conv.messages.forEach((m, idx) => {
              byId[m.id || `msg_${conversationId}_${idx}`] = m;
            });
            // Slim list / fresh open: no local messages yet — populate fully.
            if (!existing || !existing.messages?.length) {
              const messages = (conv.messages || []).map((msg, idx) => ({
                id: msg.id || `msg_${conversationId}_${idx}`,
                role: msg.role === 'ai' ? 'assistant' : msg.role,
                content: msg.role !== 'user' ? extractTextFromResponse(msg.content) : msg.content,
                chart_config: msg.chart_config || null,
                result_table: msg.result_table || null,
                follow_up_suggestions: msg.follow_up_suggestions || [],
                show_follow_up_suggestions: msg.show_follow_up_suggestions || false,
                sql: msg.sql || null,
                technical_details: msg.technical_details || null,
                show_work: msg.show_work || null,
                render_intent: msg.render_intent || null,
                timestamp: msg.timestamp || conv.created_at,
              }));
              return {
                conversations: {
                  ...state.conversations,
                  [conversationId]: {
                    id: conv._id,
                    datasetId: conv.dataset_id,
                    datasetName: conv.dataset_name,
                    title: conv.title || null,
                    messages,
                    messageCount: conv.message_count ?? messages.length,
                    firstUserMessage: conv.first_user_message || null,
                    lastMessage: conv.last_message || null,
                    createdAt: conv.created_at,
                    updatedAt: conv.updated_at || conv.created_at,
                  },
                },
              };
            }
            // Refresh case: local messages exist but heavy fields were stripped
            // from localStorage — merge them back without touching content.
            const messages = existing.messages.map((m) => {
              const full = byId[m.id];
              if (!full) return m;
              return {
                ...m,
                chart_config: full.chart_config || m.chart_config || null,
                result_table: full.result_table || m.result_table || null,
                show_work: full.show_work || m.show_work || null,
              };
            });
            return {
              conversations: {
                ...state.conversations,
                [conversationId]: { ...existing, messages },
              },
            };
          });
        } catch {
          // non-fatal — charts just stay hidden for this session
        }
      },

      // Get all conversations for a dataset
      getDatasetConversations: (datasetId) => {
        const conversations = get().conversations;
        return Object.values(conversations).filter(conv => conv.datasetId === datasetId);
      },
    }),
    {
      name: 'signal-chat-store',
      // Persist copilot mode and conversations but strip heavy data
      // (chart_config, result_table can be 50-200KB per message — strip from localStorage)
      partialize: (state) => {
        const slimConversations = {};
        for (const [id, conv] of Object.entries(state.conversations)) {
          slimConversations[id] = {
            ...conv,
            messages: (conv.messages || []).map(msg => ({
              id: msg.id,
              role: msg.role,
              content: msg.content,
              sql: msg.sql || null,
              isEdited: msg.isEdited || false,
              hasChart: !!msg.chart_config,
              render_intent: msg.render_intent || null,
              timestamp: msg.timestamp,
            })),
          };
        }
        return {
          conversations: slimConversations,
          currentConversationId: state.currentConversationId,
        };
      },
    }
  ));

// ── Cross-tab sync (BroadcastChannel) ──────────────────────────────────
// When this tab mutates conversations (send, stream finish, edit, rerun,
// hydrate, create, delete), broadcast the changed conversations so other
// open tabs apply them live. `applyingRemote` suppresses re-broadcast while
// applying a remote update, so A→B→A echo loops can't happen.
let applyingRemote = false;

const pickConvMeta = (conv) => ({
  id: conv.id,
  datasetId: conv.datasetId,
  datasetName: conv.datasetName || null,
  title: conv.title || null,
  messageCount: conv.messageCount ?? (conv.messages ? conv.messages.length : 0),
  firstUserMessage: conv.firstUserMessage || null,
  lastMessage: conv.lastMessage || null,
  createdAt: conv.createdAt,
  updatedAt: conv.updatedAt || conv.createdAt,
});

useChatStore.subscribe((state, prevState) => {
  if (applyingRemote) return;
  if (state.conversations === prevState.conversations) return;

  const next = state.conversations;
  const prev = prevState.conversations;
  for (const id of Object.keys(next)) {
    if (next[id] !== prev[id]) {
      const conv = next[id];
      broadcast('conv-update', { ...pickConvMeta(conv), messages: conv.messages || [] });
    }
  }
  for (const id of Object.keys(prev)) {
    if (!next[id]) broadcast('conv-deleted', { id });
  }
});

onCrossTabMessage((msg) => {
  if (!msg || !msg.payload) return;

  if (msg.type === 'conv-update') {
    const { id, messages, ...meta } = msg.payload;
    if (!id || !Array.isArray(messages)) return;
    applyingRemote = true;
    try {
      useChatStore.setState((state) => {
        const existing = state.conversations[id];
        const localMsgs = existing?.messages || [];
        // No-op if we already have exactly these messages
        if (
          localMsgs.length === messages.length &&
          localMsgs.every((m, i) => m.id === messages[i]?.id)
        ) {
          return state;
        }
        // If we're ahead of the sender (local has messages they don't),
        // merge by id instead of rolling back.
        let mergedMessages = messages;
        if (localMsgs.length > messages.length) {
          const remoteIds = new Set(messages.map((m) => m.id));
          mergedMessages = [...messages, ...localMsgs.filter((m) => !remoteIds.has(m.id))];
        }
        return {
          conversations: {
            ...state.conversations,
            [id]: { ...(existing || {}), ...meta, id, messages: mergedMessages },
          },
        };
      });
    } finally {
      applyingRemote = false;
    }
  } else if (msg.type === 'conv-deleted') {
    const { id } = msg.payload;
    if (!id) return;
    applyingRemote = true;
    try {
      useChatStore.setState((state) => {
        if (!state.conversations[id]) return state;
        const conversations = { ...state.conversations };
        delete conversations[id];
        return {
          conversations,
          currentConversationId:
            state.currentConversationId === id ? null : state.currentConversationId,
        };
      });
    } finally {
      applyingRemote = false;
    }
  }
});

export default useChatStore;
