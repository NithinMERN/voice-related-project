// Saves everything as JSON files in the data folder. No database needed.
import fs from 'node:fs';
import path from 'node:path';

export function createStore(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const file = (name) => path.join(folder, `${name}.json`);

  return {
    read(name, fallback) {
      if (!fs.existsSync(file(name))) return fallback;
      return JSON.parse(fs.readFileSync(file(name), 'utf8'));
    },
    write(name, value) {
      const text = JSON.stringify(value, null, 2);
      const temp = `${file(name)}.tmp`;
      fs.writeFileSync(temp, text);
      try {
        fs.renameSync(temp, file(name));
      } catch {
        // Antivirus on Windows can briefly lock the file, so write it directly.
        fs.writeFileSync(file(name), text);
        fs.rmSync(temp, { force: true });
      }
    }
  };
}
