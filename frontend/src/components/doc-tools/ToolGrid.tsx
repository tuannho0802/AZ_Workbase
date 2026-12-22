'use client';

import { Card, Col, Row, Tag, Typography } from 'antd';
import { CATEGORY_LABEL, DOC_TOOLS, type DocToolCategory, type DocToolId } from '@/lib/doc-tools/tools';

const ORDER: DocToolCategory[] = ['pdf', 'convert', 'ocr'];

export function ToolGrid({ onOpen }: { onOpen: (id: DocToolId) => void }) {
  return (
    <div>
      {ORDER.map((cat) => (
        <section key={cat} style={{ marginBottom: 24 }}>
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            {CATEGORY_LABEL[cat]}
          </Typography.Title>
          <Row gutter={[12, 12]}>
            {DOC_TOOLS.filter((t) => t.category === cat).map((t) => (
              <Col key={t.id} xs={24} sm={12} lg={8} xxl={6}>
                <Card
                  hoverable
                  size="small"
                  role="button"
                  tabIndex={0}
                  aria-label={t.title}
                  onClick={() => onOpen(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpen(t.id);
                    }
                  }}
                  style={{ height: '100%' }}
                >
                  <Typography.Text strong>{t.title}</Typography.Text>
                  {t.beta && (
                    <Tag color="orange" style={{ marginLeft: 8 }}>
                      Thử nghiệm
                    </Tag>
                  )}
                  <Typography.Paragraph type="secondary" style={{ margin: '4px 0 0' }}>
                    {t.description}
                  </Typography.Paragraph>
                </Card>
              </Col>
            ))}
          </Row>
        </section>
      ))}
    </div>
  );
}
