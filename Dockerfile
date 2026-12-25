# One image: the React app is built into the API's wwwroot, and the API serves both.
#   docker build -t beurips .
#   docker run -p 8080:8080 -e ConnectionStrings__Default="Server=...;Database=beurips;User ID=...;Password=..." -e Jwt__Key=... beurips

FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN mkdir -p ../server/BeurIPS.Api && npm run build

FROM mcr.microsoft.com/dotnet/sdk:8.0 AS api
WORKDIR /src/server/BeurIPS.Api
COPY server/BeurIPS.Api/BeurIPS.Api.csproj ./
RUN dotnet restore
COPY server/BeurIPS.Api/ ./
COPY db/ /src/db/
COPY --from=web /src/server/BeurIPS.Api/wwwroot ./wwwroot
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=api /out ./
ENV ASPNETCORE_ENVIRONMENT=Production \
    Storage__Path=/app/storage \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
# Railway (and most hosts) say which port to listen on in $PORT
CMD ["sh", "-c", "ASPNETCORE_URLS=http://0.0.0.0:${PORT:-8080} exec dotnet BeurIPS.Api.dll"]
