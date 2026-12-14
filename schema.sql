-- Base D1 lkn-compres: es guarden els documents tal com es llegeixen.
-- Tot el creuament (assignacions, retards, estat) es calcula al Worker (src/logica.js).

CREATE TABLE IF NOT EXISTS comandes (
  num TEXT PRIMARY KEY,               -- 2026/7104
  data TEXT, proveidor TEXT, ref TEXT, adreca TEXT, base_imposable REAL,
  anterior INTEGER NOT NULL DEFAULT 0,
  creat_per TEXT, creat_el TEXT
);
CREATE TABLE IF NOT EXISTS linies_comanda (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  num_comanda TEXT NOT NULL REFERENCES comandes(num) ON DELETE CASCADE,
  ordre INTEGER, codi_pf TEXT, codi_pett TEXT, descripcio TEXT,
  grup TEXT,                          -- client / agent / obra (línies de comentari de la comanda)
  quantitat REAL, preu REAL, dte REAL, preu_net REAL
);
CREATE INDEX IF NOT EXISTS ix_lc_com ON linies_comanda(num_comanda, codi_pett);
CREATE INDEX IF NOT EXISTS ix_lc_codi ON linies_comanda(codi_pett);

CREATE TABLE IF NOT EXISTS confirmacions (
  num TEXT PRIMARY KEY,               -- CE26-00945
  data TEXT, destinacio TEXT, imposable REAL, transportista TEXT,
  revisada INTEGER NOT NULL DEFAULT 0, nota TEXT, revisada_per TEXT, revisada_el TEXT,
  creat_per TEXT, creat_el TEXT
);
CREATE TABLE IF NOT EXISTS linies_confirmacio (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  num_conf TEXT NOT NULL REFERENCES confirmacions(num) ON DELETE CASCADE,
  ordre INTEGER, num_comanda TEXT, data_comanda TEXT, codi_pett TEXT, descripcio TEXT,
  quantitat REAL, preu_net REAL, import REAL, data_sortida TEXT
);
CREATE INDEX IF NOT EXISTS ix_lcf ON linies_confirmacio(num_conf);

CREATE TABLE IF NOT EXISTS albarans (
  num TEXT PRIMARY KEY,               -- DDT26-01953
  data TEXT,                          -- data de sortida d'Itàlia
  destinacio TEXT, colls REAL, pes_net REAL, pes_brut REAL, transportista TEXT,
  data_entrada TEXT,                  -- entrada al magatzem de LKN
  entrada_per TEXT,
  creat_per TEXT, creat_el TEXT
);
CREATE TABLE IF NOT EXISTS linies_albara (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  num_albara TEXT NOT NULL REFERENCES albarans(num) ON DELETE CASCADE,
  ordre INTEGER, num_comanda TEXT, data_comanda TEXT, num_conf TEXT,
  codi_pett TEXT, codi_pf TEXT, model TEXT, descripcio TEXT, quantitat REAL, nota TEXT
);
CREATE INDEX IF NOT EXISTS ix_la ON linies_albara(num_albara);

-- Canvis manuals de data prevista (avisos de retard per correu), amb historial
CREATE TABLE IF NOT EXISTS canvis_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  linia_comanda_id INTEGER NOT NULL REFERENCES linies_comanda(id) ON DELETE CASCADE,
  data_anterior TEXT, data_nova TEXT NOT NULL, motiu TEXT, usuari TEXT, creat_el TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_cd ON canvis_data(linia_comanda_id);

CREATE TABLE IF NOT EXISTS config (clau TEXT PRIMARY KEY, valor TEXT);

-- Registre de qui ha fet què
CREATE TABLE IF NOT EXISTS registre (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quan TEXT, usuari TEXT, accio TEXT, detall TEXT
);
