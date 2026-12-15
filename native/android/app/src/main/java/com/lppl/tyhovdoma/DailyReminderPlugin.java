package com.lppl.tyhovdoma;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "DailyReminder", permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public final class DailyReminderPlugin extends Plugin {
    @PluginMethod public void getState(PluginCall call) {
        getBridge().executeOnMainThread(() -> resolveState(call));
    }

    @PluginMethod public void configure(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        Integer minute = call.getInt("minute");
        if (enabled == null || minute == null || minute < 0 || minute >= 1440) {
            call.reject("Invalid daily reminder configuration.", "INVALID_REMINDER");
            return;
        }
        getBridge().executeOnMainThread(() -> {
            if (enabled && Build.VERSION.SDK_INT >= 33
                    && getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "permissionResult");
            } else {
                apply(call);
            }
        });
    }

    @PermissionCallback private void permissionResult(PluginCall call) {
        // Retain the chosen time even when permission is denied, but do not schedule.
        getBridge().executeOnMainThread(() -> apply(call));
    }

    private void apply(PluginCall call) {
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enabled")) && DailyReminder.allowed(getContext());
        DailyReminder.configure(getContext(), enable, call.getInt("minute", DailyReminder.DEFAULT_MINUTE));
        resolveState(call);
    }

    private void resolveState(PluginCall call) {
        JSObject state = new JSObject();
        state.put("enabled", DailyReminder.enabled(getContext()));
        state.put("allowed", DailyReminder.allowed(getContext()));
        state.put("minute", DailyReminder.minute(getContext()));
        call.resolve(state);
    }
}
