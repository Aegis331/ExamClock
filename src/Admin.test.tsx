import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LoginForm, formatAdminTime } from './Admin';

describe('管理后台界面', () => {
  it('登录页提供密码输入、显示切换和错误反馈', () => {
    const html = renderToStaticMarkup(<LoginForm onLogin={() => {}} busy={false} error="密码错误" />);
    expect(html).toContain('管理员身份验证');
    expect(html).toContain('type="password"');
    expect(html).toContain('显示密码');
    expect(html).toContain('密码错误');
  });

  it('访客时间按东八区展示', () => {
    expect(formatAdminTime('2026-12-06T16:05:06.000Z')).toContain('2026/12/07 00:05:06');
  });
});
