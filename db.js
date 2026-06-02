const fs = require('fs');
const path = require('path');
const dataDir = path.join(__dirname, 'data');
const dataFile = path.join(dataDir, 'expeditions.json');

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(dataFile)) fs.writeFileSync(dataFile, JSON.stringify({ expeditions: [] }, null, 2));

function readData() {
  return JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
}

function writeData(data) {
  fs.writeFileSync(dataFile, JSON.stringify(data, null, 2));
}

module.exports = {
  get(id) {
    const data = readData();
    return data.expeditions.find(exp => exp.id === id) || null;
  },
  save(exp) {
    const data = readData();
    const idx = data.expeditions.findIndex(item => item.id === exp.id);
    if (idx !== -1) data.expeditions[idx] = exp;
    else data.expeditions.push(exp);
    writeData(data);
  },
  all() {
    return readData().expeditions;
  },
  remove(id) {
    const data = readData();
    data.expeditions = data.expeditions.filter(exp => exp.id !== id);
    writeData(data);
  }
};
