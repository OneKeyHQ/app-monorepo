package so.onekey.app.wallet.floatingchart;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;

import java.util.Collections;

public final class OneKeyFloatingChartPackage extends BaseReactPackage {
    @Nullable
    @Override
    public NativeModule getModule(@NonNull String name, @NonNull ReactApplicationContext context) {
        return OneKeyFloatingChartModule.NAME.equals(name) ? new OneKeyFloatingChartModule(context) : null;
    }

    @Override
    public ReactModuleInfoProvider getReactModuleInfoProvider() {
        return () -> Collections.singletonMap(OneKeyFloatingChartModule.NAME, new ReactModuleInfo(
            OneKeyFloatingChartModule.NAME, OneKeyFloatingChartModule.class.getName(), false, false, false, false));
    }
}
