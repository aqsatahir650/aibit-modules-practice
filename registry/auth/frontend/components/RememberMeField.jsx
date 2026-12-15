import React from 'react';

import styles from '../styles/auth.module.css';

export default function RememberMeField({
    enabled = false,
    checked = false,
    onChange,
    label = 'Remember me',
    disabled = false
}) {

    if (!enabled) {
        return null;
    }

    return (
        <label className={styles.rememberMe}>
            <input
                type="checkbox"
                name="rememberMe"
                checked={Boolean(checked)}
                disabled={disabled}
                onChange={event =>
                    onChange?.(event.target.checked)
                }
            />
            <span>{label}</span>
        </label>
    );
}
