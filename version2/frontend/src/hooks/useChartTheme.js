import { useTheme } from '@/store/themeStore';

export function useChartTheme() {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const colors = {
    revenue: '#E85002',
    expense: '#EF4444',
    profit: '#14B8A6',
    neutral: '#9CA3AF',
    text: '#FFFFFF',
    textMuted: '#9CA3AF',
    gridColor: 'rgba(255, 255, 255, 0.06)',
    cardBg: '#161618',
    hoverBg: '#1F1F23',
    hoverBorder: '#3E3E42',
    axisLine: 'rgba(255, 255, 255, 0.08)',
    border: 'rgba(255, 255, 255, 0.08)',
    lineColor: 'rgba(255, 255, 255, 0.03)',
    categorical: [
      '#2DD4BF',
      '#F59E0B',
      '#EC4899',
      '#3B82F6',
      '#10B981',
      '#F97316',
      '#E85002',
    ],
  };

  const lightColors = {
    revenue: '#E85002',
    expense: '#DC2626',
    profit: '#0D9488',
    neutral: '#64748B',
    text: '#0A0A0C',
    textMuted: '#64748B',
    gridColor: 'rgba(0, 0, 0, 0.06)',
    cardBg: '#FFFFFF',
    hoverBg: '#F8FAFC',
    hoverBorder: '#E2E8F0',
    axisLine: 'rgba(0, 0, 0, 0.08)',
    border: 'rgba(0, 0, 0, 0.08)',
    lineColor: 'rgba(0, 0, 0, 0.03)',
    categorical: [
      '#0D9488',
      '#D97706',
      '#DB2777',
      '#2563EB',
      '#059669',
      '#EA580C',
      '#E85002',
    ],
  };

  const activeColors = isDark ? colors : lightColors;

  const baseLayout = {
    paper_bgcolor: 'transparent',
    plot_bgcolor: 'transparent',
    font: {
      family: 'Inter, system-ui, sans-serif',
      color: activeColors.text,
      size: 13,
    },
    margin: { t: 28, r: 24, b: 50, l: 60 },
    autosize: true,
    hoverlabel: {
      bgcolor: activeColors.hoverBg,
      bordercolor: activeColors.hoverBorder,
      font: { color: activeColors.text, family: 'Inter, system-ui, sans-serif', size: 13 },
    },
    xaxis: {
      showgrid: true,
      gridcolor: activeColors.gridColor,
      gridwidth: 1,
      zeroline: false,
      tickfont: { color: activeColors.textMuted, size: 12 },
      linecolor: activeColors.axisLine,
      titlefont: { color: activeColors.textMuted, size: 12 },
    },
    yaxis: {
      showgrid: true,
      gridcolor: activeColors.gridColor,
      gridwidth: 1,
      zeroline: false,
      tickfont: { color: activeColors.textMuted, size: 12 },
      linecolor: activeColors.axisLine,
      titlefont: { color: activeColors.textMuted, size: 12 },
    },
  };

  const config = {
    responsive: true,
    displayModeBar: false,
    displaylogo: false,
  };

  const palettes = {
    bar: activeColors.categorical,
    line: activeColors.categorical,
    pie: activeColors.categorical,
    scatter: activeColors.categorical,
    box: activeColors.categorical,
    area: activeColors.categorical,
    default: activeColors.categorical,
    heatmap: isDark
      ? [[0, '#1e1b4b'], [0.2, '#4338ca'], [0.4, '#E85002'], [0.6, '#E85002'], [0.8, '#E85002'], [1, '#c4b5fd']]
      : [[0, '#f5f3ff'], [0.2, '#ddd6fe'], [0.4, '#c4b5fd'], [0.6, '#E85002'], [0.8, '#E85002'], [1, '#E85002']],
  };

  const getPalette = (chartType) => {
    const normalized = (chartType || '').toLowerCase().replace('_chart', '').replace('_plot', '');
    return palettes[normalized] || palettes.default;
  };

  return { 
    colors: activeColors, 
    baseLayout, 
    config,
    palettes,
    getPalette,
    isDark 
  };
}
