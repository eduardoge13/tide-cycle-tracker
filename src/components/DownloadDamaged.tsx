import { downloadFile } from '../lib/share';
import { useStore } from '../lib/store';
import { Icon } from './ui';

export function DownloadDamaged() {
  const { damaged, today } = useStore();
  if (damaged === null) return null;
  return (
    <div className="row-actions">
      <button className="btn btn-secondary btn-sm" onClick={() => downloadFile(damaged, `datos-danados-${today}.json`)}>
        <Icon name="download" size={18} /> Descargar datos dañados
      </button>
    </div>
  );
}
