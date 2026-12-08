// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
vi.mock('lottie-web', () => ({ default: { loadAnimation: vi.fn() } }));
vi.mock('../hooks/useBridgeStatus', () => ({ useBridgeStatus: () => 'ready' }));
vi.mock('../services/ws', () => ({ subscribe: vi.fn() }));
vi.mock('../i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock('../components/services/ChannelLogModal', () => ({ ChannelLogModal: () => null }));
import { StatusPanel } from '../components/services/StatusPanel';
import { useServicesStore } from '../stores/services';
afterEach(cleanup);
it('closes only the scheduler launched by this bridge', () => {
  const stopService = vi.fn().mockResolvedValue(true);
  const original = useServicesStore.getState().stopService;
  try {
    useServicesStore.setState({ loading: false, stopService, services: [
      { name: 'scheduler', pid: null, memMb: null, cpuPct: null, lastError: '', id: 'reflect/scheduler.py', status: 'running', running: true, managed: false, canStop: true },
    ] });
    const ui = render(<StatusPanel />);
    fireEvent.click(ui.getByRole('button', { name: /common\.close$/ }));
    expect(stopService).toHaveBeenCalledWith('reflect/scheduler.py');
  } finally { useServicesStore.setState({ stopService: original }); }
});
it.each([true, false])('shared services expose no lifecycle takeover (running=%s)', (running) => {
  useServicesStore.setState({ loading: false, services: [
    { name: 'conductor', pid: null, memMb: null, cpuPct: null, lastError: '', id: 'frontends/conductor.py', status: running ? 'running' : 'offline', running, managed: false, canStart: true },
    { name: 'scheduler', pid: null, memMb: null, cpuPct: null, lastError: '', id: 'reflect/scheduler.py', status: running ? 'running' : 'offline', running, managed: false, canStart: true },
  ] });
  const ui = render(<StatusPanel />);
  const close = ui.queryByRole('button', { name: /common\.close$/ }) as HTMLButtonElement | null;
  if (running) expect(close?.disabled).toBe(true);
  else expect(close).toBeNull();
  expect(ui.queryByText('act.stop')).toBeNull();
  expect(ui.queryByText('act.exit')).toBeNull();
  expect(ui.queryByText('act.restart')).toBeNull();
  expect(ui.queryAllByText('act.start')).toHaveLength(running ? 0 : 2);
});
