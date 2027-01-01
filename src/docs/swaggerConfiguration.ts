import swaggerJSDoc from 'swagger-jsdoc';
import { version } from '../../package.json';
import { env } from '../env';

export const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Developer Portfolio API',
      version,
      description:
        'Documentação da API de portfólio pessoal com autenticação e CRUDs.',
    },
    servers: [
      {
        url: 'http://localhost:8081',
        description: 'Servidor de Desenvolvimento',
      },
      {
        url: env.SELF_URL,
        description: 'Servidor de Produção',
      },
    ],
    components: {
      securitySchemes: {
        ServiceToken: { type: 'http', scheme: 'bearer' },
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },
  apis: [
    './src/controllers/**/*.ts',
    './src/docs/schemas/*.yaml',
    './src/docs/schemas/*.yml',
    './src/docs/paths/*.yaml',
  ],
};

export const swaggerSpec = swaggerJSDoc(swaggerOptions);
