import { getNativeEarnStorage } from './nativeEarnStorage';
import { SimpleDbEntityBase } from './SimpleDbEntityBase';

export abstract class SimpleDbEntityEarnStorage<
  T,
> extends SimpleDbEntityBase<T> {
  constructor() {
    super(getNativeEarnStorage());
  }
}
