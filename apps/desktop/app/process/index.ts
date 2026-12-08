import HttpServerInit from './HttpServer';

import type { ILocalStore } from '../libs/store';
import type { BrowserWindow } from 'electron';

export type IDependencies = {
  mainWindow: BrowserWindow;
  store: ILocalStore;
};

const init = async () => {
  HttpServerInit();
};

export default init;
