import { createCalculationSession, Result } from '../core/engine';
import { summarize } from '../core/view';
import { csv, inventory, bomHeader, mappingFile } from '../core/report';
import { portSearch } from '../core/ports';
import { workbook } from '../core/workbook';
import { readAudit } from '../core/audit';
import { Project } from '../core/config';

const calculate = createCalculationSession();
const channel = self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void };
let result: Result | undefined, p: Project, search: ReturnType<typeof portSearch> | undefined;
self.onmessage = async ({ data }) => {
  const { op, revision } = data;
  const reply = (message: object, transfer: Transferable[] = []) =>
    channel.postMessage({ ...message, revision }, transfer);
  try {
    if (op === 'metadata') {
      p = data.project;
      return;
    }
    if (op === 'calculate') {
      p = data.project;
      search = undefined;
      result = undefined;
      result = calculate(p, (progress) => reply({ progress }));
      search = portSearch(result);
      reply({ view: summarize(result) });
    } else if (result) {
      if (op === 'ports' && search) reply({ ports: search(data.query, data.start, data.request) });
      else if (op === 'audit') reply({ audit: await readAudit(data.file, result) });
      else if (op === 'xlsx') {
        const download = await workbook(result, p, data.a);
        reply({ download, ext: 'xlsx' }, [download]);
      } else if (op === 'csv' || op === 'mapping') {
        reply({
          download: op === 'csv' ? csv([bomHeader, ...inventory(result)]) : mappingFile(result),
          ext: op === 'csv' ? 'csv' : 'ports.csv',
        });
      }
    }
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : 'Processing failed', op });
  }
};
