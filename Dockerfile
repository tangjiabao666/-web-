ARG JAVA_BASE=eclipse-temurin:17-jre-alpine
FROM ${JAVA_BASE}
WORKDIR /app
COPY classes ./classes
COPY public ./public
COPY drivers/opengauss-jdbc-3.0.0.jar ./opengauss-jdbc.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "--add-modules", "jdk.httpserver", "-cp", "classes:opengauss-jdbc.jar", "LibraryServer"]
