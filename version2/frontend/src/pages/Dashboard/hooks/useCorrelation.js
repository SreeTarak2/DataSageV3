import { useState, useEffect, useMemo } from 'react';
import { dashboardAPI } from '../../../services/api';
import useDashboardActionStore from '../../../store/dashboardActionStore';

/**
 * useCorrelation — fetch the Pearson correlation matrix for a dataset.
 *
 * Follows the dashboard's cross-filter context, so the matrix and the
 * strongest-pairs panel describe the currently selected slice.
 *
 * Returns `{ correlation, loading, error }` where `correlation` is
 * `{ columns, matrix, sample_size, top_pairs }` or null when unavailable.
 */
export const useCorrelation = (datasetId, maxColumns = 12, enabled = true) => {
  const crossFilters = useDashboardActionStore((s) => s.crossFilters);
  const filterSignature = useMemo(
    () => (crossFilters?.length ? JSON.stringify(crossFilters) : null),
    [crossFilters]
  );

  const [correlation, setCorrelation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!datasetId || !enabled) {
      setCorrelation(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    dashboardAPI
      .getCorrelation(datasetId, maxColumns, filterSignature)
      .then((res) => {
        if (!cancelled) setCorrelation(res.data || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.response?.data?.detail || err?.message || 'Failed to load correlations');
          setCorrelation(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [datasetId, maxColumns, filterSignature, enabled]);

  return { correlation, loading, error };
};

export default useCorrelation;
