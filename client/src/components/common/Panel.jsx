import { cx } from '../../utils/format.js';

/** Section card with an optional header row. */
export function Panel({ title, icon: Icon, action, className, bodyClassName, children, as: Tag = 'section', ...props }) {
  const headingId = title ? `panel-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : undefined;
  return (
    <Tag className={cx('panel overflow-hidden', className)} aria-labelledby={headingId} {...props}>
      {title && (
        <header className="panel-header">
          <h2 id={headingId} className="panel-title flex items-center gap-2">
            {Icon && <Icon className="size-4 text-pitch-400" aria-hidden="true" />}
            {title}
          </h2>
          {action}
        </header>
      )}
      <div className={cx('p-4', bodyClassName)}>{children}</div>
    </Tag>
  );
}
