"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
const config_1 = require("@nestjs/config");
const common_1 = require("@nestjs/common");
const common_2 = require("@nestjs/common");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    const config = app.get(config_1.ConfigService);
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
    }));
    app.enableCors({
        origin: config.get('CORS_ORIGIN') ?? 'http://localhost:5173',
    });
    app.enableVersioning({
        type: common_2.VersioningType.URI,
    });
    await app.listen(config.get('PORT') ?? 3000, '0.0.0.0');
}
bootstrap();
//# sourceMappingURL=main.js.map