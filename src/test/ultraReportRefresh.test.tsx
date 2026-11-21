import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUltraDeliveries } from '@/hooks/useUltraDeliveries';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 'ultra-user' } as { id: string } | null, profile: { company_id: 'company' } },
  from: vi.fn(),
  eq: vi.fn(),
  result: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from } }));

const mount = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const hook = renderHook(() => useUltraDeliveries('2026-11-20', { sentOnly: true }), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...hook, client };
};

describe('Ultra reports', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.auth.user = { id: 'ultra-user' };
    const query = { eq: mocks.eq, order: vi.fn() };
    mocks.eq.mockReturnValue(query);
    query.order.mockImplementation((_field, options) => options.ascending ? mocks.result() : query);
    mocks.from.mockReturnValue({ select: () => query });
  });
  afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

  it('loads the 13 sent deliveries from November 20 after another device sends them', async () => {
    mocks.result.mockResolvedValueOnce({ data: [], error: null });
    mocks.result.mockResolvedValue({
      data: Array.from({ length: 13 }, (_, i) => ({ id: String(i), delivery_date: '2026-11-20', sent_to_central: true })),
      error: null,
    });
    const { result, unmount, client } = mount();
    await waitFor(() => expect(result.current.data).toEqual([]));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await waitFor(() => expect(result.current.data).toHaveLength(13));
    expect(mocks.eq).toHaveBeenCalledWith('company_id', 'company');
    expect(mocks.eq).toHaveBeenCalledWith('delivery_date', '2026-11-20');
    expect(mocks.eq).toHaveBeenCalledWith('sent_to_central', true);
    unmount(); client.clear();
  });

  it('does not request protected reports while signed out', async () => {
    mocks.auth.user = null;
    const { result, unmount, client } = mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(result.current.fetchStatus).toBe('idle');
    expect(mocks.from).not.toHaveBeenCalled();
    unmount(); client.clear();
  });

  it('keeps a failed load distinguishable from an empty report', async () => {
    mocks.result.mockResolvedValue({ data: null, error: new Error('permission denied') });
    const { result, unmount, client } = mount();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
    unmount(); client.clear();
  });
});