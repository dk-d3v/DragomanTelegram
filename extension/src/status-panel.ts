import type { HostResponse } from '../../shared/protocol.ts';
import { loadDiagnostics } from './diagnostics.ts';
import { PROBLEMS } from './message-view.ts';
import type { StorageArea } from './settings.ts';

const UNKNOWN = 'Bilinmiyor';

/** Fills the "Durum" section of the options page. */
export async function openStatusPanel(
  document: Document,
  storage: StorageArea,
  askHost: () => Promise<HostResponse>,
): Promise<void> {
  const show = (id: string, text: string) => {
    document.getElementById(id)!.textContent = text;
  };
  const button = document.getElementById('status-check') as HTMLButtonElement;

  async function check(): Promise<void> {
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
    for (const id of ['status-host', 'status-claude', 'status-login']) show(id, 'Denetleniyor…');
    const answer = await askHost();
    // Read after the answer, so that an error the check itself caused is shown.
    const { lastError, pageProblem } = await loadDiagnostics(storage);

    if (answer.type === 'status') {
      show('status-host', `Çalışıyor (sürüm ${answer.hostVersion})`);
      show('status-claude', answer.claudeVersion ? `Sürüm ${answer.claudeVersion}` : 'Bu bilgisayarda bulunamadı. Claude Code\'u kurun.');
      const closed = 'Kapalı. Terminalde "claude" komutunu çalıştırıp oturum açın.';
      show('status-login', answer.claudeVersion === null ? UNKNOWN : answer.loggedIn ? 'Açık' : closed);
    } else {
      show('status-host', 'Ulaşılamıyor. Proje klasöründeki scripts\\install.ps1 betiğini çalıştırın.');
      show('status-claude', UNKNOWN);
      show('status-login', UNKNOWN);
    }
    show('status-page', pageProblem ? `Bulunamayan: ${pageProblem.missing.join(', ')} (${time(pageProblem.at)})` : 'Sorun görülmedi');
    show('status-error', lastError ? [PROBLEMS[lastError.code], lastError.detail, `(${time(lastError.at)})`].filter(Boolean).join(' ') : 'Yok');
    button.removeAttribute('aria-busy');
    button.disabled = false;
  }

  button.addEventListener('click', () => void check());
  await check();
}

function time(at: number): string {
  return new Date(at).toLocaleString('tr', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}
